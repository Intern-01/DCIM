using Dcim.Api.Database;
using Microsoft.EntityFrameworkCore;

namespace Dcim.Api.Modules.Telemetry;

/// <summary>
/// Once a day (first run 1 minute after start): drops QuestDB day partitions of `point_values` older than the
/// `retention_raw_days` setting (default 90, minimum 1). Only whole days go, so up to one extra day is kept.
/// </summary>
public sealed class RetentionService(IServiceScopeFactory scopes, QuestDbReader questDb, TimeProvider clock, ILogger<RetentionService> log)
    : BackgroundService
{
    public const string SettingKey = "retention_raw_days";
    public const int DefaultDays = 90;

    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        try
        {
            await Task.Delay(TimeSpan.FromMinutes(1), clock, stop);
            while (!stop.IsCancellationRequested)
            {
                try { await RunOnceAsync(stop); }
                catch (Exception e) when (e is not OperationCanceledException) { log.LogWarning("Retention run failed: {Error}", e.Message); }
                await Task.Delay(TimeSpan.FromDays(1), clock, stop);
            }
        }
        catch (OperationCanceledException) { }
    }

    /// <summary>Drops what is due now; returns the partitions dropped.</summary>
    public async Task<IReadOnlyList<string>> RunOnceAsync(CancellationToken ct)
    {
        int days;
        using (var scope = scopes.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<DcimDbContext>();
            var value = await db.Settings.AsNoTracking().Where(s => s.Key == SettingKey).Select(s => s.Value).FirstOrDefaultAsync(ct);
            days = int.TryParse(value, out var d) && d >= 1 ? d : DefaultDays;
        }

        var cutoff = clock.GetUtcNow().UtcDateTime.Date.AddDays(-days);
        var partitions = await questDb.PartitionsAsync(ct);
        var due = partitions.Where(p => DateTime.TryParse(p, System.Globalization.CultureInfo.InvariantCulture,
            System.Globalization.DateTimeStyles.AssumeUniversal | System.Globalization.DateTimeStyles.AdjustToUniversal, out var day) && day < cutoff).ToList();
        if (due.Count == 0) return [];

        await questDb.DropPartitionsBeforeAsync(cutoff, ct);
        log.LogInformation("Retention: dropped {Count} QuestDB partitions older than {Cutoff:yyyy-MM-dd} ({Days} days)", due.Count, cutoff, days);
        return due;
    }
}
