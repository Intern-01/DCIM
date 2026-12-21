using System.Collections.Concurrent;
using System.Data;
using System.Globalization;
using Dcim.Api.Database;
using Dcim.Api.Database.Entities;
using Dcim.Api.Modules.Collection;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using NpgsqlTypes;

namespace Dcim.Api.Modules.Alarms;

/// <summary>A raised or cleared alarm, for the notifier.</summary>
public sealed record AlarmEvent(long AlarmId, bool Raised);

/// <summary>
/// Rule evaluator (plan 14.1), called by the poller after each poll. A rule whose condition stays true for its delay raises
/// one alarm; the first reading that no longer breaks it clears the alarm. A device that goes offline raises one
/// <c>comm_loss</c> alarm, cleared by the next good poll. Writes are plain SQL so the audit log keeps user actions only.
/// Polls of one device never overlap, so a rule is never evaluated twice at the same time.
/// </summary>
public sealed class AlarmEngine(AlarmNotifier notifier, TimeProvider clock, ILogger<AlarmEngine> log)
{
    public const string CommLossSeverity = AlarmSeverities.Critical;

    /// <summary>When each rule's condition first became true (rules still inside their delay).</summary>
    private readonly ConcurrentDictionary<long, DateTime> _since = new();

    private sealed record RuleRow(long Id, long PointId, string Condition, double Threshold, int DelayS, string Severity, string? Message,
        string PointName, string Role, string? Unit, string ItemName);

    public async Task EvaluateAsync(DcimDbContext db, IReadOnlyList<PointResult> results, CancellationToken ct)
    {
        var values = results.Where(r => r.Value is not null).GroupBy(r => r.PointId).ToDictionary(g => g.Key, g => g.First().Value!.Value);
        if (values.Count == 0) return;
        var ids = values.Keys.ToList();
        var rules = await (from r in db.AlarmRules.AsNoTracking()
                           join p in db.Points on r.PointId equals p.Id
                           join i in db.Items on p.ItemId equals i.Id
                           where r.Enabled && ids.Contains(r.PointId)
                           select new RuleRow(r.Id, r.PointId, r.Condition, r.Threshold, r.DelayS, r.Severity, r.Message, p.Name, p.Role, p.Unit, i.Name))
            .ToListAsync(ct);
        if (rules.Count == 0) return;

        var ruleIds = rules.Select(r => r.Id).ToList();
        var active = (await db.Alarms.AsNoTracking().Where(a => a.State == "active" && a.RuleId != null && ruleIds.Contains(a.RuleId.Value))
                .Select(a => new { a.Id, RuleId = a.RuleId!.Value }).ToListAsync(ct))
            .ToLookup(a => a.RuleId, a => a.Id);
        var now = clock.GetUtcNow().UtcDateTime;

        foreach (var rule in rules)
        {
            var value = values[rule.PointId];
            if (AlarmConditions.Breaks(rule.Condition, value, rule.Threshold))
            {
                if (active[rule.Id].Any())
                {
                    _since.TryRemove(rule.Id, out _);
                    continue;
                }
                var since = _since.GetOrAdd(rule.Id, now);
                if ((now - since).TotalSeconds < rule.DelayS) continue;
                _since.TryRemove(rule.Id, out _);
                var id = await InsertAsync(db, rule.Id, rule.PointId, null, "threshold", rule.Severity, Message(rule, value), value, now, ct);
                log.LogInformation("Alarm {Id} raised ({Severity}): {Message}", id, rule.Severity, Message(rule, value));
                notifier.Enqueue(new AlarmEvent(id, true));
            }
            else
            {
                _since.TryRemove(rule.Id, out _);
                foreach (var id in active[rule.Id])
                {
                    await ClearAsync(db, id, now, ct);
                    log.LogInformation("Alarm {Id} cleared", id);
                    notifier.Enqueue(new AlarmEvent(id, false));
                }
            }
        }
    }

    /// <summary>The device just went offline: one comm_loss alarm per device.</summary>
    public async Task CommLostAsync(DcimDbContext db, DeviceConnection device, string? error, CancellationToken ct)
    {
        if (await db.Alarms.AnyAsync(a => a.DeviceConnectionId == device.Id && a.Kind == "comm_loss" && a.State == "active", ct)) return;
        var itemName = await db.Items.Where(i => i.Id == device.ItemId).Select(i => i.Name).FirstOrDefaultAsync(ct) ?? $"Item {device.ItemId}";
        var message = $"{itemName}: no response from {device.Host}:{device.Port}" + (string.IsNullOrWhiteSpace(error) ? "" : $" ({error.Trim()})");
        var id = await InsertAsync(db, null, null, device.Id, "comm_loss", CommLossSeverity, message, null, clock.GetUtcNow().UtcDateTime, ct);
        log.LogWarning("Alarm {Id} raised: {Message}", id, message);
        notifier.Enqueue(new AlarmEvent(id, true));
    }

    /// <summary>A good poll: clears the device's comm_loss alarm, if any.</summary>
    public async Task CommRestoredAsync(DcimDbContext db, long deviceId, CancellationToken ct)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        var cleared = await db.Database.SqlQuery<long>($"""
            UPDATE alarms SET state = 'cleared', cleared_at = {now}, updated_at = {now}
            WHERE device_connection_id = {deviceId} AND kind = 'comm_loss' AND state = 'active'
            RETURNING id AS "Value"
            """).ToListAsync(ct);
        foreach (var id in cleared)
        {
            log.LogInformation("Alarm {Id} cleared (device {Device} answered)", id, deviceId);
            notifier.Enqueue(new AlarmEvent(id, false));
        }
    }

    /// <summary>Forgets a rule's pending delay (rule changed or deleted).</summary>
    public void Forget(long ruleId) => _since.TryRemove(ruleId, out _);

    private static string Number(double v) => v.ToString(Math.Abs(v) >= 100 ? "0.#" : "0.##", CultureInfo.InvariantCulture);

    private static string Message(RuleRow r, double value)
    {
        var unit = string.IsNullOrEmpty(r.Unit) ? "" : $" {r.Unit}";
        var shown = EnumLabels.For(r.Role, value) ?? Number(value) + unit;
        if (!string.IsNullOrWhiteSpace(r.Message))
        {
            var text = r.Message.Trim();
            return string.Equals(text, shown, StringComparison.OrdinalIgnoreCase) ? $"{r.ItemName} {r.PointName}: {text}" : $"{r.ItemName} {r.PointName}: {text} ({shown})";
        }
        return r.Condition switch
        {
            AlarmConditions.Above => $"{r.ItemName} {r.PointName} {shown} above {Number(r.Threshold)}{unit}",
            AlarmConditions.Below => $"{r.ItemName} {r.PointName} {shown} below {Number(r.Threshold)}{unit}",
            AlarmConditions.EqualTo => $"{r.ItemName} {r.PointName} is {shown}",
            _ => $"{r.ItemName} {r.PointName} is {shown}, expected {EnumLabels.For(r.Role, r.Threshold) ?? Number(r.Threshold)}",
        };
    }

    private static async Task<long> InsertAsync(DcimDbContext db, long? ruleId, long? pointId, long? deviceId, string kind, string severity,
        string message, double? value, DateTime now, CancellationToken ct)
    {
        var conn = (NpgsqlConnection)db.Database.GetDbConnection();
        if (conn.State != ConnectionState.Open) await conn.OpenAsync(ct);
        await using var cmd = new NpgsqlCommand("""
            INSERT INTO alarms (rule_id, point_id, device_connection_id, kind, severity, message, value, raised_at, state, created_at)
            VALUES (@rule, @point, @device, @kind, @severity, @message, @value, @now, 'active', @now)
            RETURNING id
            """, conn);
        cmd.Parameters.Add(new NpgsqlParameter("rule", NpgsqlDbType.Bigint) { Value = (object?)ruleId ?? DBNull.Value });
        cmd.Parameters.Add(new NpgsqlParameter("point", NpgsqlDbType.Bigint) { Value = (object?)pointId ?? DBNull.Value });
        cmd.Parameters.Add(new NpgsqlParameter("device", NpgsqlDbType.Bigint) { Value = (object?)deviceId ?? DBNull.Value });
        cmd.Parameters.Add(new NpgsqlParameter("kind", NpgsqlDbType.Text) { Value = kind });
        cmd.Parameters.Add(new NpgsqlParameter("severity", NpgsqlDbType.Text) { Value = severity });
        cmd.Parameters.Add(new NpgsqlParameter("message", NpgsqlDbType.Text) { Value = message });
        cmd.Parameters.Add(new NpgsqlParameter("value", NpgsqlDbType.Double) { Value = (object?)value ?? DBNull.Value });
        cmd.Parameters.Add(new NpgsqlParameter("now", NpgsqlDbType.TimestampTz) { Value = now });
        return (long)(await cmd.ExecuteScalarAsync(ct))!;
    }

    private static Task ClearAsync(DcimDbContext db, long id, DateTime now, CancellationToken ct) =>
        db.Database.ExecuteSqlAsync($"UPDATE alarms SET state = 'cleared', cleared_at = {now}, updated_at = {now} WHERE id = {id} AND state = 'active'", ct);
}
