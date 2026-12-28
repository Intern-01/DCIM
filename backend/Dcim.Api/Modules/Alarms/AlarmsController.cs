using Dcim.Api.Common.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Dcim.Api.Modules.Alarms;

/// <summary>Alarms (plan §4, M13): active list, history, acknowledge, comment, rules, recipients, notification test.</summary>
[ApiController]
[Route("api")]
[Tags("Alarms")]
[Authorize(Policy = Policies.Viewer)]
public class AlarmsController(AlarmService service) : ControllerBase
{
    /// <summary>Active alarms below a location, critical first, newest first.</summary>
    [HttpGet("alarms/active")]
    public Task<List<AlarmDto>> Active([FromQuery] long? locationId, CancellationToken ct) => service.ActiveAsync(locationId, ct);

    /// <summary>Active alarm counts (top bar).</summary>
    [HttpGet("alarms/counts")]
    public Task<AlarmCountDto> Counts([FromQuery] long? locationId, CancellationToken ct) => service.CountsAsync(locationId, ct);

    /// <summary>Every alarm, newest first. state: active | cleared | unacknowledged.</summary>
    [HttpGet("alarms/history")]
    public Task<AlarmPageDto> History([FromQuery] long? locationId, [FromQuery] DateTime? from, [FromQuery] DateTime? to, [FromQuery] string? severity,
        [FromQuery] string? kind, [FromQuery] string? state, [FromQuery] string? search, [FromQuery] int page = 1, [FromQuery] int pageSize = 50,
        CancellationToken ct = default) =>
        service.HistoryAsync(new AlarmFilter(locationId, from, to, severity, kind, state, search), page, pageSize, ct);

    [HttpGet("alarms/{id:long}")]
    public Task<AlarmDto> Get(long id, CancellationToken ct) => service.GetAsync(id, ct);

    /// <summary>Acknowledge: records the time and the user (system until phase 15), with an optional comment. 409 if already acknowledged.</summary>
    [HttpPost("alarms/{id:long}/ack")]
    [Authorize(Policy = Policies.Editor)]
    public Task<AlarmDto> Ack(long id, [FromBody] AckDto? dto, CancellationToken ct) => service.AckAsync(id, dto?.Comment, ct);

    /// <summary>Sets or clears the comment of any alarm.</summary>
    [HttpPut("alarms/{id:long}/comment")]
    [Authorize(Policy = Policies.Editor)]
    public Task<AlarmDto> Comment(long id, [FromBody] CommentDto dto, CancellationToken ct) => service.CommentAsync(id, dto.Comment, ct);

    [HttpGet("alarm-rules")]
    public Task<List<AlarmRuleDto>> Rules([FromQuery] long? locationId, [FromQuery] long? itemId, CancellationToken ct) => service.RulesAsync(locationId, itemId, ct);

    [HttpPost("alarm-rules")]
    [Authorize(Policy = Policies.Admin)]
    public async Task<ActionResult<AlarmRuleDto>> CreateRule(AlarmRuleWriteDto dto, CancellationToken ct)
    {
        var created = await service.CreateRuleAsync(dto, ct);
        return Created($"/api/alarm-rules/{created.Id}", created);
    }

    [HttpPut("alarm-rules/{id:long}")]
    [Authorize(Policy = Policies.Admin)]
    public Task<AlarmRuleDto> UpdateRule(long id, AlarmRuleWriteDto dto, CancellationToken ct) => service.UpdateRuleAsync(id, dto, ct);

    [HttpDelete("alarm-rules/{id:long}")]
    [Authorize(Policy = Policies.Admin)]
    public async Task<IActionResult> DeleteRule(long id, CancellationToken ct)
    {
        await service.DeleteRuleAsync(id, ct);
        return NoContent();
    }

    [HttpPatch("alarm-rules/bulk")]
    [Authorize(Policy = Policies.Admin)]
    public Task<AlarmRuleBulkResultDto> BulkChangeRules(AlarmRuleBulkDto dto, CancellationToken ct) => service.BulkChangeRulesAsync(dto, ct);

    [HttpPost("alarm-rules/bulk-delete")]
    [Authorize(Policy = Policies.Admin)]
    public Task<AlarmRuleBulkResultDto> BulkDeleteRules(AlarmRuleIdsDto dto, CancellationToken ct) => service.BulkDeleteRulesAsync(dto, ct);

    /// <summary>Default rules from the model templates for every point that has no rule yet (optionally one device's points).</summary>
    [HttpPost("alarm-rules/defaults")]
    [Authorize(Policy = Policies.Admin)]
    public Task<DefaultRulesResultDto> Defaults([FromQuery] long? deviceId, CancellationToken ct) => service.CreateDefaultRulesAsync(deviceId, ct);

    [HttpGet("notification-recipients")]
    public Task<List<RecipientDto>> Recipients(CancellationToken ct) => service.RecipientsAsync(ct);

    [HttpPost("notification-recipients")]
    [Authorize(Policy = Policies.Admin)]
    public async Task<ActionResult<RecipientDto>> CreateRecipient(RecipientWriteDto dto, CancellationToken ct)
    {
        var created = await service.CreateRecipientAsync(dto, ct);
        return Created($"/api/notification-recipients/{created.Id}", created);
    }

    [HttpPut("notification-recipients/{id:long}")]
    [Authorize(Policy = Policies.Admin)]
    public Task<RecipientDto> UpdateRecipient(long id, RecipientWriteDto dto, CancellationToken ct) => service.UpdateRecipientAsync(id, dto, ct);

    [HttpDelete("notification-recipients/{id:long}")]
    [Authorize(Policy = Policies.Admin)]
    public async Task<IActionResult> DeleteRecipient(long id, CancellationToken ct)
    {
        await service.DeleteRecipientAsync(id, ct);
        return NoContent();
    }

    /// <summary>Sends a test email and / or SMS now and returns what the server or gateway answered (or why it could not send).</summary>
    [HttpPost("notifications/test")]
    [Authorize(Policy = Policies.Admin)]
    public async Task<NotificationTestResultDto> Test(NotificationTestDto dto, [FromServices] NotificationSender sender, [FromServices] ILogger<AlarmsController> log,
        CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(dto.Email) && string.IsNullOrWhiteSpace(dto.Mobile))
            throw Common.Errors.ApiException.Invalid("email", "Give an email address or a mobile number to test.");
        var results = new List<ChannelResultDto>();
        if (!string.IsNullOrWhiteSpace(dto.Email))
            results.Add(await sender.EmailAsync(dto.Email.Trim(), "[DCIM] Test email", "Test email from DCIM.\r\nSettings › Notifications.\r\n", ct));
        if (!string.IsNullOrWhiteSpace(dto.Mobile))
            results.Add(await sender.SmsAsync(dto.Mobile.Trim(), "DCIM test SMS", ct));
        foreach (var r in results)
            log.LogInformation("Notification test {Channel} to {To}: {Result} {Response}", r.Channel, r.To, r.Ok ? "sent" : "failed", r.Response);
        return new NotificationTestResultDto(results);
    }
}
