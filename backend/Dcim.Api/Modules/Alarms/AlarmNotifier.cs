using System.Globalization;
using System.Net.Sockets;
using System.Text;
using System.Threading.Channels;
using Dcim.Api.Common;
using Dcim.Api.Database;
using Dcim.Api.Modules.Admin;
using MailKit.Net.Smtp;
using MailKit.Security;
using Microsoft.EntityFrameworkCore;
using MimeKit;

namespace Dcim.Api.Modules.Alarms;

/// <summary>
/// Sends email (and SMS, when on) to the matching recipients on every raise and clear (plan 14.3).
/// A recipient matches when the alarm's item is in the recipient's location (or the recipient has none) and the
/// severity is at least the recipient's minimum. Sending runs off the poll path; each result is logged.
/// </summary>
public sealed class AlarmNotifier(IServiceScopeFactory scopes, ILogger<AlarmNotifier> log) : BackgroundService
{
    private readonly Channel<AlarmEvent> _queue = Channel.CreateBounded<AlarmEvent>(new BoundedChannelOptions(1000) { FullMode = BoundedChannelFullMode.DropOldest });

    public void Enqueue(AlarmEvent e) => _queue.Writer.TryWrite(e);

    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        await foreach (var e in _queue.Reader.ReadAllAsync(stop))
        {
            try { await SendAsync(e, stop); }
            catch (OperationCanceledException) when (stop.IsCancellationRequested) { return; }
            catch (Exception ex) { log.LogError(ex, "Notification for alarm {Id} failed", e.AlarmId); }
        }
    }

    private async Task SendAsync(AlarmEvent e, CancellationToken ct)
    {
        using var scope = scopes.CreateScope();
        var alarms = scope.ServiceProvider.GetRequiredService<AlarmService>();
        var sender = scope.ServiceProvider.GetRequiredService<NotificationSender>();
        var db = scope.ServiceProvider.GetRequiredService<DcimDbContext>();
        var alarm = await alarms.GetAsync(e.AlarmId, ct);

        var emailOn = await sender.EmailEnabledAsync(ct);
        var smsOn = await sender.SmsEnabledAsync(ct);
        if (!emailOn && !smsOn) return;

        var index = await LocationIndex.LoadAsync(db, ct);
        var recipients = (await db.NotificationRecipients.AsNoTracking().ToListAsync(ct))
            .Where(r => AlarmSeverities.Rank(alarm.Severity) >= AlarmSeverities.Rank(r.MinSeverity))
            .Where(r => r.LocationId is null || (alarm.LocationId is { } loc && index.Exists(r.LocationId.Value) && index.SelfAndDescendants(r.LocationId.Value).Contains(loc)))
            .ToList();
        if (recipients.Count == 0) return;

        var (subject, body, sms) = Compose(alarm, e.Raised);
        foreach (var r in recipients)
        {
            if (emailOn && r.EmailEnabled && !string.IsNullOrWhiteSpace(r.Email)) Log(await sender.EmailAsync(r.Email, subject, body, ct), e.AlarmId);
            if (smsOn && r.SmsEnabled && !string.IsNullOrWhiteSpace(r.Mobile)) Log(await sender.SmsAsync(r.Mobile, sms, ct), e.AlarmId);
        }
    }

    private void Log(ChannelResultDto r, long alarmId)
    {
        if (r.Ok) log.LogInformation("Alarm {Id}: {Channel} to {To} sent: {Response}", alarmId, r.Channel, r.To, r.Response);
        else log.LogWarning("Alarm {Id}: {Channel} to {To} failed: {Response}", alarmId, r.Channel, r.To, r.Response);
    }

    public static (string Subject, string Body, string Sms) Compose(AlarmDto a, bool raised)
    {
        var what = raised ? "raised" : "cleared";
        var sev = a.Severity.ToUpperInvariant();
        var subject = $"[DCIM] {sev} {what}: {a.Message}";
        var t = (DateTime? d) => d?.ToString("yyyy-MM-dd HH:mm:ss 'UTC'", CultureInfo.InvariantCulture) ?? "-";
        var body = new StringBuilder()
            .AppendLine($"State:     {(raised ? "Raised" : "Cleared")}")
            .AppendLine($"Severity:  {sev}")
            .AppendLine($"Alarm:     {a.Message}")
            .AppendLine($"Item:      {a.ItemName ?? "-"}")
            .AppendLine($"Location:  {a.LocationPath ?? "-"}")
            .AppendLine($"Point:     {a.PointName ?? (a.Kind == "comm_loss" ? "Communication" : "-")}")
            .AppendLine($"Raised:    {t(a.RaisedAt)}")
            .AppendLine($"Cleared:   {t(a.ClearedAt)}")
            .AppendLine($"Alarm id:  {a.Id}")
            .ToString();
        var sms = $"DCIM {sev} {what}: {a.Message}";
        return (subject, body, sms.Length > 300 ? sms[..300] : sms);
    }
}

/// <summary>SMTP (MailKit) and HTTP SMS gateway sending with the settings from Settings › Notifications.</summary>
public sealed class NotificationSender(SettingsService settings, IHttpClientFactory http)
{
    public async Task<bool> EmailEnabledAsync(CancellationToken ct) => await settings.GetAsync("email_enabled", ct) == "true";
    public async Task<bool> SmsEnabledAsync(CancellationToken ct) => await settings.GetAsync("sms_enabled", ct) == "true";

    public async Task<ChannelResultDto> EmailAsync(string to, string subject, string body, CancellationToken ct)
    {
        var host = (await settings.GetAsync("smtp_host", ct))?.Trim();
        var from = (await settings.GetAsync("smtp_from", ct))?.Trim();
        if (string.IsNullOrEmpty(host)) return new("email", to, false, "SMTP is not configured: no SMTP host in Settings › Notifications.");
        if (string.IsNullOrEmpty(from)) return new("email", to, false, "SMTP is not configured: no From address in Settings › Notifications.");
        var port = int.TryParse(await settings.GetAsync("smtp_port", ct), out var p) ? p : 587;
        var security = await settings.GetAsync("smtp_security", ct) switch
        {
            "none" => SecureSocketOptions.None,
            "ssl" => SecureSocketOptions.SslOnConnect,
            _ => SecureSocketOptions.StartTls,
        };
        var user = (await settings.GetAsync("smtp_username", ct))?.Trim();
        var password = await settings.GetAsync("smtp_password", ct);

        var message = new MimeMessage();
        message.From.Add(new MailboxAddress(await settings.GetAsync("smtp_from_name", ct) ?? "DCIM", from));
        try { message.To.Add(MailboxAddress.Parse(to)); }
        catch (ParseException) { return new("email", to, false, $"'{to}' is not an email address."); }
        message.Subject = subject;
        message.Body = new TextPart("plain") { Text = body };

        using var client = new SmtpClient { Timeout = 15_000 };
        try
        {
            await client.ConnectAsync(host, port, security, ct);
            if (!string.IsNullOrEmpty(user)) await client.AuthenticateAsync(user, password ?? "", ct);
            var result = await client.SendAsync(new SmtpSendRequest(message), ct);
            await client.DisconnectAsync(true, ct);
            var code = result is SmtpSendResult smtp ? $"{(int)smtp.StatusCode} " : "";
            return new("email", to, true, $"{host}:{port} {code}{result.ResponseText}".Trim());
        }
        catch (SmtpCommandException e) { return new("email", to, false, $"{host}:{port} {(int)e.StatusCode} {e.Message}"); }
        catch (SmtpProtocolException e) { return new("email", to, false, $"{host}:{port} protocol error: {e.Message}"); }
        catch (AuthenticationException e) { return new("email", to, false, $"{host}:{port} sign-in failed: {e.Message}"); }
        catch (SocketException e) { return new("email", to, false, $"Could not connect to {host}:{port}: {e.Message}"); }
        catch (Exception e) when (e is IOException or TimeoutException or SslHandshakeException || (e is OperationCanceledException && !ct.IsCancellationRequested))
        {
            return new("email", to, false, $"{host}:{port} {e.Message}");
        }
    }

    /// <summary>
    /// GET the gateway URL with {to}, {text}, {sender} and {key} filled in (URL-encoded). When the template has no {key},
    /// the API key goes in an <c>X-API-Key</c> header.
    /// </summary>
    public async Task<ChannelResultDto> SmsAsync(string to, string text, CancellationToken ct)
    {
        var template = (await settings.GetAsync("sms_gateway_url", ct))?.Trim();
        if (string.IsNullOrEmpty(template)) return new("sms", to, false, "SMS is not configured: no gateway URL in Settings › Notifications.");
        if (!template.Contains("{to}") || !template.Contains("{text}")) return new("sms", to, false, "The gateway URL must contain {to} and {text}.");
        var key = await settings.GetAsync("sms_api_key", ct) ?? "";
        var sender = await settings.GetAsync("sms_sender", ct) ?? "";
        var url = template.Replace("{to}", Uri.EscapeDataString(to.Trim())).Replace("{text}", Uri.EscapeDataString(text))
            .Replace("{sender}", Uri.EscapeDataString(sender)).Replace("{key}", Uri.EscapeDataString(key));
        using var request = new HttpRequestMessage(HttpMethod.Get, url);
        if (!template.Contains("{key}") && key.Length > 0) request.Headers.Add("X-API-Key", key);
        try
        {
            using var client = http.CreateClient("sms");
            client.Timeout = TimeSpan.FromSeconds(15);
            using var response = await client.SendAsync(request, ct);
            var content = await response.Content.ReadAsStringAsync(ct);
            var shown = $"{(int)response.StatusCode} {response.ReasonPhrase} {(content.Length > 200 ? content[..200] : content)}".Trim();
            return new("sms", to, response.IsSuccessStatusCode, shown);
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or UriFormatException or InvalidOperationException)
        {
            return new("sms", to, false, $"Gateway not reached: {e.Message}");
        }
    }
}
