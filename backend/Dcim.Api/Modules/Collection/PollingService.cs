using System.Collections.Concurrent;
using Dcim.Api.Database;
using Dcim.Api.Database.Entities;
using Dcim.Api.Modules.Alarms;
using Dcim.Api.Modules.Telemetry;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Npgsql;
using NpgsqlTypes;

namespace Dcim.Api.Modules.Collection;

/// <summary>
/// Polls every enabled device on its own interval, at most 16 at a time. Each poll updates points.last_*,
/// the latest-value cache and the device's comm status (offline after 3 failed polls in a row), and queues
/// values for QuestDB when they change or when the point's log interval has passed. After each poll the alarm rules of the
/// device's points are evaluated, and going offline / answering again raises / clears its comm-loss alarm.
/// Status and value updates are plain SQL, so they do not fill the audit log.
/// </summary>
public sealed class PollingService(
    IServiceScopeFactory scopes,
    DeviceReader reader,
    LatestValueCache cache,
    TelemetryWriter writer,
    AlarmEngine alarms,
    IOptions<CollectionOptions> options,
    TimeProvider clock,
    ILogger<PollingService> log) : BackgroundService
{
    private static readonly TimeSpan Tick = TimeSpan.FromMilliseconds(250);
    private static readonly TimeSpan ReloadEvery = TimeSpan.FromSeconds(10);

    private readonly ConcurrentDictionary<long, int> _failures = new();
    private readonly ConcurrentDictionary<long, (double Value, DateTime Ts)> _logged = new();

    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        try { await LoadCacheAsync(stop); }
        catch (Exception e) when (e is not OperationCanceledException) { log.LogWarning(e, "Could not preload the latest-value cache"); }

        if (!options.Value.Enabled)
        {
            log.LogInformation("Device polling is off (Collection:Enabled = false)");
            return;
        }

        using var gate = new SemaphoreSlim(Math.Max(1, options.Value.MaxConcurrentDevices));
        var running = new ConcurrentDictionary<long, bool>();
        var due = new Dictionary<long, DateTimeOffset>();
        List<(long Id, int IntervalS)> devices = [];
        var reloadAt = DateTimeOffset.MinValue;

        while (!stop.IsCancellationRequested)
        {
            var now = clock.GetUtcNow();
            if (now >= reloadAt)
            {
                try
                {
                    devices = await EnabledDevicesAsync(stop);
                    var ids = devices.Select(d => d.Id).ToHashSet();
                    foreach (var gone in due.Keys.Where(k => !ids.Contains(k)).ToList()) due.Remove(gone);
                }
                catch (Exception e) when (e is not OperationCanceledException) { log.LogWarning("Device list not loaded: {Error}", e.Message); }
                reloadAt = now + ReloadEvery;
            }

            var added = 0;
            for (var i = 0; i < devices.Count; i++)
            {
                var (id, interval) = devices[i];
                // First polls start 10 ms apart, so a large site is read evenly over the interval and not in one burst.
                if (!due.TryGetValue(id, out var at)) due[id] = at = now + TimeSpan.FromMilliseconds(added++ * 10 % (interval * 1000));
                if (now < at || !running.TryAdd(id, true)) continue;
                due[id] = at + TimeSpan.FromSeconds(interval) > now ? at + TimeSpan.FromSeconds(interval) : now + TimeSpan.FromSeconds(interval);
                _ = Task.Run(async () =>
                {
                    try
                    {
                        await gate.WaitAsync(stop);
                        try { await PollDeviceAsync(id, stop); }
                        finally { gate.Release(); }
                    }
                    catch (OperationCanceledException) { }
                    catch (Exception e) { log.LogError(e, "Poll of device {Device} failed", id); }
                    finally { running.TryRemove(id, out _); }
                }, CancellationToken.None);
            }

            try { await Task.Delay(Tick, clock, stop); } catch (OperationCanceledException) { }
        }

        // Let in-flight polls finish (they observe the same token).
        for (var i = 0; i < 40 && !running.IsEmpty; i++) await Task.Delay(50, CancellationToken.None);
    }

    private async Task<List<(long, int)>> EnabledDevicesAsync(CancellationToken ct)
    {
        using var scope = scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<DcimDbContext>();
        var rows = await db.DeviceConnections.AsNoTracking().Where(d => d.Enabled)
            .OrderBy(d => d.Id).Select(d => new { d.Id, d.PollIntervalS }).ToListAsync(ct);
        return [.. rows.Select(r => (r.Id, Math.Max(1, r.PollIntervalS)))];
    }

    private async Task LoadCacheAsync(CancellationToken ct)
    {
        using var scope = scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<DcimDbContext>();
        var points = await db.Points.AsNoTracking().ToListAsync(ct);
        foreach (var p in points) cache.Set(new LatestValue(p.Id, p.ItemId, p.Role, p.LastValue, p.LastText, p.LastTs, p.Quality));
        log.LogInformation("Latest-value cache loaded with {Count} points", points.Count);
    }

    /// <summary>Reads one device now and stores the result. Returns null if the device does not exist.</summary>
    public async Task<DeviceRead?> PollDeviceAsync(long deviceId, CancellationToken ct)
    {
        using var scope = scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<DcimDbContext>();
        var device = await db.DeviceConnections.AsNoTracking().FirstOrDefaultAsync(d => d.Id == deviceId, ct);
        if (device is null) return null;
        var points = await db.Points.AsNoTracking().Where(p => p.DeviceConnectionId == deviceId && p.Enabled).ToListAsync(ct);

        var read = await reader.ReadAsync(device, points, ct);
        await StoreAsync(db, device, points, read, ct);
        return read;
    }

    private async Task StoreAsync(DcimDbContext db, DeviceConnection device, List<Point> points, DeviceRead read, CancellationToken ct)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        var byId = points.ToDictionary(p => p.Id);

        if (read.Reached)
        {
            _failures[device.Id] = 0;
            var bad = read.Points.Where(r => r.Error is not null).ToList();
            var error = bad.Count == 0 ? null : $"{bad.Count} of {read.Points.Count} points: {bad[0].Error}";
            await db.DeviceConnections.Where(d => d.Id == device.Id).ExecuteUpdateAsync(s => s
                .SetProperty(d => d.CommStatus, "online")
                .SetProperty(d => d.LastSuccessAt, now)
                .SetProperty(d => d.LastError, error), ct);

            await UpdatePointsAsync(db, read.Points, now, ct);
            foreach (var r in read.Points)
            {
                if (!byId.TryGetValue(r.PointId, out var p)) continue;
                if (r.Value is { } v)
                {
                    cache.Set(new LatestValue(p.Id, p.ItemId, p.Role, v, r.Text, now, "good"));
                    if (ShouldLog(p, v, now)) writer.Enqueue(p.Id, v, now);
                }
                else cache.Set(new LatestValue(p.Id, p.ItemId, p.Role, p.LastValue, p.LastText, p.LastTs, "bad"));
            }
            await RunAlarmsAsync(() => alarms.CommRestoredAsync(db, device.Id, ct), device.Id);
            await RunAlarmsAsync(() => alarms.EvaluateAsync(db, read.Points, ct), device.Id);
            return;
        }

        var failures = _failures.AddOrUpdate(device.Id, 1, (_, n) => n + 1);
        var offline = failures >= options.Value.OfflineAfterFailures;
        await db.DeviceConnections.Where(d => d.Id == device.Id).ExecuteUpdateAsync(s => s
            .SetProperty(d => d.CommStatus, d => offline ? "offline" : d.CommStatus)
            .SetProperty(d => d.LastError, read.Error), ct);
        if (offline && device.CommStatus != "offline")
        {
            await db.Points.Where(p => p.DeviceConnectionId == device.Id).ExecuteUpdateAsync(s => s.SetProperty(p => p.Quality, "stale"), ct);
            foreach (var p in points) cache.Set(new LatestValue(p.Id, p.ItemId, p.Role, p.LastValue, p.LastText, p.LastTs, "stale"));
            log.LogWarning("Device {Device} ({Host}:{Port}) offline after {Failures} failed polls: {Error}",
                device.Id, device.Host, device.Port, failures, read.Error);
        }
        if (offline) await RunAlarmsAsync(() => alarms.CommLostAsync(db, device, read.Error, ct), device.Id);
    }

    /// <summary>An alarm failure is logged and never stops polling.</summary>
    private async Task RunAlarmsAsync(Func<Task> work, long deviceId)
    {
        try { await work(); }
        catch (Exception e) when (e is not OperationCanceledException) { log.LogError(e, "Alarm evaluation for device {Device} failed", deviceId); }
    }

    private bool ShouldLog(Point p, double value, DateTime now)
    {
        if (_logged.TryGetValue(p.Id, out var last) && last.Value.Equals(value) && (now - last.Ts).TotalSeconds < Math.Max(1, p.LogIntervalS))
            return false;
        _logged[p.Id] = (value, now);
        return true;
    }

    private static Task UpdatePointsAsync(DcimDbContext db, IReadOnlyList<PointResult> results, DateTime now, CancellationToken ct)
    {
        if (results.Count == 0) return Task.CompletedTask;
        const string sql = """
            UPDATE points AS p SET
              last_value = CASE WHEN v.q = 'good' THEN v.val ELSE p.last_value END,
              last_text  = CASE WHEN v.q = 'good' THEN v.txt ELSE p.last_text END,
              last_ts    = CASE WHEN v.q = 'good' THEN @ts ELSE p.last_ts END,
              quality    = v.q
            FROM unnest(@ids, @vals, @txts, @qs) AS v(id, val, txt, q)
            WHERE p.id = v.id
            """;
        return db.Database.ExecuteSqlRawAsync(sql, [
            new NpgsqlParameter("ts", NpgsqlDbType.TimestampTz) { Value = now },
            new NpgsqlParameter("ids", NpgsqlDbType.Array | NpgsqlDbType.Bigint) { Value = results.Select(r => r.PointId).ToArray() },
            new NpgsqlParameter("vals", NpgsqlDbType.Array | NpgsqlDbType.Double) { Value = results.Select(r => r.Value).ToArray() },
            new NpgsqlParameter("txts", NpgsqlDbType.Array | NpgsqlDbType.Text) { Value = results.Select(r => r.Text).ToArray() },
            new NpgsqlParameter("qs", NpgsqlDbType.Array | NpgsqlDbType.Text) { Value = results.Select(r => r.Value is null ? "bad" : "good").ToArray() },
        ], ct);
    }
}
