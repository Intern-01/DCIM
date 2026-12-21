using System.Globalization;
using Dcim.Api.Common.Errors;
using Dcim.Api.Database;
using Dcim.Api.Database.Entities;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;

namespace Dcim.Api.Modules.Admin;

/// <summary>Reads and changes the <c>settings</c> table through <see cref="SettingCatalog"/>. Secrets are stored encrypted.</summary>
public sealed class SettingsService(DcimDbContext db, IDataProtectionProvider protection)
{
    private readonly IDataProtector _protector = protection.CreateProtector("Dcim.Settings.v1");

    public async Task<List<SettingDto>> ListAsync(CancellationToken ct)
    {
        var rows = await db.Settings.AsNoTracking().ToDictionaryAsync(s => s.Key, s => s.Value, ct);
        return SettingCatalog.All.Select(d =>
        {
            var stored = rows.GetValueOrDefault(d.Key);
            var isSet = !string.IsNullOrEmpty(stored);
            return new SettingDto(d.Key, d.Group, d.Kind, d.IsSecret ? null : isSet ? stored : d.Default, isSet, d.Default, d.Min, d.Max, d.Choices);
        }).ToList();
    }

    /// <summary>The stored value or the default; secrets come back decrypted. For other services (mail, SMS, retention).</summary>
    public async Task<string?> GetAsync(string key, CancellationToken ct)
    {
        var def = SettingCatalog.ByKey.GetValueOrDefault(key) ?? throw new ArgumentException($"Unknown setting {key}.", nameof(key));
        var stored = await db.Settings.AsNoTracking().Where(s => s.Key == key).Select(s => s.Value).FirstOrDefaultAsync(ct);
        if (string.IsNullOrEmpty(stored)) return def.Default;
        if (!def.IsSecret) return stored;
        try { return _protector.Unprotect(stored); }
        catch (System.Security.Cryptography.CryptographicException) { return null; }
    }

    public async Task<DisplaySettingsDto> DisplayAsync(CancellationToken ct)
    {
        var rows = await db.Settings.AsNoTracking().Where(s => s.Key.StartsWith("threshold_")).ToDictionaryAsync(s => s.Key, s => s.Value, ct);
        double Read(string key)
        {
            var value = Number(rows.GetValueOrDefault(key));
            return double.IsNaN(value) ? Number(SettingCatalog.ByKey[key].Default) : value;
        }
        LimitsDto Pair(int i) => new(Read(SettingCatalog.ThresholdPairs[i].Warn), Read(SettingCatalog.ThresholdPairs[i].Crit));
        return new DisplaySettingsDto(Pair(0), Pair(1), Pair(2));
    }

    /// <summary>
    /// Changes the keys given and leaves the others. An empty value clears a setting (back to its default).
    /// A secret sent as null is kept; sent as "" it is cleared.
    /// </summary>
    public async Task<List<SettingDto>> UpdateAsync(Dictionary<string, string?> changes, CancellationToken ct)
    {
        var rows = await db.Settings.ToDictionaryAsync(s => s.Key, ct);
        var errors = new Dictionary<string, string[]>();
        var pending = new Dictionary<string, string?>();
        // What each setting will be after this change ("set" stands in for a stored secret).
        var after = SettingCatalog.All.ToDictionary(d => d.Key, d =>
        {
            var stored = rows.GetValueOrDefault(d.Key)?.Value;
            return string.IsNullOrEmpty(stored) ? d.Default : d.IsSecret ? "set" : stored;
        });

        foreach (var (key, raw) in changes)
        {
            if (!SettingCatalog.ByKey.TryGetValue(key, out var def)) { errors[key] = ["Unknown setting."]; continue; }
            if (def.IsSecret && raw is null) continue;
            var text = raw?.Trim();
            if (string.IsNullOrEmpty(text)) { pending[key] = null; after[key] = def.Default; continue; }
            var (value, error) = def.Normalize(text);
            if (error is not null) { errors[key] = [error]; continue; }
            pending[key] = value;
            after[key] = value;
        }

        foreach (var (warn, crit) in SettingCatalog.ThresholdPairs)
            if (!errors.ContainsKey(warn) && !errors.ContainsKey(crit) && Number(after[warn]) >= Number(after[crit]))
                errors[warn] = ["Warning must be below critical."];
        if (after["email_enabled"] == "true")
        {
            if (string.IsNullOrEmpty(after["smtp_host"])) errors.TryAdd("smtp_host", ["Needed while email is on."]);
            if (string.IsNullOrEmpty(after["smtp_from"])) errors.TryAdd("smtp_from", ["Needed while email is on."]);
        }
        if (after["sms_enabled"] == "true" && string.IsNullOrEmpty(after["sms_gateway_url"]))
            errors.TryAdd("sms_gateway_url", ["Needed while SMS is on."]);
        if (errors.Count > 0) throw ApiException.Invalid(errors);

        foreach (var (key, value) in pending)
        {
            var row = rows.GetValueOrDefault(key);
            if (value is null)
            {
                if (row is not null) db.Settings.Remove(row);
                continue;
            }
            var stored = SettingCatalog.ByKey[key].IsSecret ? _protector.Protect(value) : value;
            if (row is null) db.Settings.Add(new Setting { Key = key, Value = stored });
            else if (SettingCatalog.ByKey[key].IsSecret || row.Value != stored) row.Value = stored;
        }
        await db.SaveChangesAsync(ct);
        return await ListAsync(ct);
    }

    private static double Number(string? text) =>
        double.TryParse(text, NumberStyles.Float, CultureInfo.InvariantCulture, out var d) ? d : double.NaN;
}
