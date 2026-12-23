using Dcim.Api.Database;
using Dcim.Api.Database.Entities;
using Microsoft.EntityFrameworkCore;

namespace Dcim.Api.Modules.Telemetry;

/// <summary>Live rack values: sum of the rack PDUs and the hottest front inlet.</summary>
public sealed record RackLive(long CabinetId, double? MeasuredKw, double? MeasuredAmps, double? MaxInletC, DateTime? OldestTs);

/// <summary>Room environment from the sensors that read the room's air: room sensors and rack fronts, not rack rears or a fenced yard.</summary>
public sealed record RoomEnvironment(long LocationId, double? AvgTempC, double? MaxTempC, double? AvgHumidityPct, double? MaxHumidityPct,
    int SensorCount, DateTime? OldestTs);

/// <summary>
/// Values computed from points: rack measured kW / A, rack max inlet, room average and maximum.
/// Uses the poller's latest-value cache, falling back to the stored last value; points with quality "bad" are left out.
/// </summary>
public sealed class DerivedValues(DcimDbContext db, LatestValueCache cache)
{
    private static readonly string[] RackRoles = ["pdu_kw", "pdu_inlet_a", "temperature"];
    private static readonly string[] SensorRoles = ["temperature", "humidity"];

    private sealed record Row(long Id, long ItemId, string Role, double? LastValue, DateTime? LastTs, string Quality);

    private (double Value, DateTime? Ts)? Current(Row p)
    {
        if (cache.TryGet(p.Id, out var v)) return v.Value is { } x && v.Quality != "bad" ? (x, v.Ts) : null;
        return p.LastValue is { } y && p.Quality != "bad" ? (y, p.LastTs) : null;
    }

    public async Task<Dictionary<long, RackLive>> RacksAsync(IReadOnlyCollection<long> cabinetIds, CancellationToken ct)
    {
        if (cabinetIds.Count == 0) return [];
        var inside = await db.Items.AsNoTracking().Where(i => i.CabinetId != null && cabinetIds.Contains(i.CabinetId.Value))
            .Select(i => new { i.Id, CabinetId = i.CabinetId!.Value, i.ItemClass, i.SensorPosition }).ToListAsync(ct);
        var itemIds = inside.Select(i => i.Id).ToList();
        var points = await db.Points.AsNoTracking().Where(p => p.Enabled && itemIds.Contains(p.ItemId) && RackRoles.Contains(p.Role))
            .Select(p => new Row(p.Id, p.ItemId, p.Role, p.LastValue, p.LastTs, p.Quality)).ToListAsync(ct);
        var byItem = points.ToLookup(p => p.ItemId);

        var result = new Dictionary<long, RackLive>();
        foreach (var cabinetId in cabinetIds.Distinct())
        {
            var items = inside.Where(i => i.CabinetId == cabinetId).ToList();
            var kw = items.SelectMany(i => byItem[i.Id]).Where(p => p.Role == "pdu_kw").Select(Current).OfType<(double Value, DateTime? Ts)>().ToList();
            var amps = items.SelectMany(i => byItem[i.Id]).Where(p => p.Role == "pdu_inlet_a").Select(Current).OfType<(double Value, DateTime? Ts)>().ToList();
            var inlet = items.Where(i => i.ItemClass == ItemClasses.Sensor && (i.SensorPosition ?? "front_mid").StartsWith("front", StringComparison.Ordinal))
                .SelectMany(i => byItem[i.Id]).Where(p => p.Role == "temperature").Select(Current).OfType<(double Value, DateTime? Ts)>().ToList();
            var all = kw.Concat(amps).Concat(inlet).Select(v => v.Ts).Where(t => t is not null).ToList();
            result[cabinetId] = new RackLive(cabinetId,
                kw.Count == 0 ? null : Math.Round(kw.Sum(v => v.Value), 2),
                amps.Count == 0 ? null : Math.Round(amps.Sum(v => v.Value), 1),
                inlet.Count == 0 ? null : Math.Round(inlet.Max(v => v.Value), 1),
                all.Count == 0 ? null : all.Min());
        }
        return result;
    }

    public async Task<Dictionary<long, RoomEnvironment>> RoomsAsync(IReadOnlyCollection<long> roomIds, CancellationToken ct)
    {
        if (roomIds.Count == 0) return [];
        var rear = SensorPlaces.RearIds(db);
        var outdoors = SensorPlaces.OutdoorIds(db);
        var sensors = await db.Items.AsNoTracking()
            .Where(i => i.ItemClass == ItemClasses.Sensor && roomIds.Contains(i.LocationId) && i.Status != ItemStatuses.Archived)
            .Select(i => new { i.Id, i.LocationId, Elsewhere = rear.Contains(i.Id) || outdoors.Contains(i.Id) }).ToListAsync(ct);
        var ids = sensors.Select(s => s.Id).ToList();
        var points = await db.Points.AsNoTracking().Where(p => p.Enabled && ids.Contains(p.ItemId) && SensorRoles.Contains(p.Role))
            .Select(p => new Row(p.Id, p.ItemId, p.Role, p.LastValue, p.LastTs, p.Quality)).ToListAsync(ct);
        var byItem = points.ToLookup(p => p.ItemId);

        var result = new Dictionary<long, RoomEnvironment>();
        foreach (var roomId in roomIds.Distinct())
        {
            var mine = sensors.Where(s => s.LocationId == roomId).ToList();
            // exhaust air and open air would push the room's figures up without the room being warm
            var air = mine.Where(s => !s.Elsewhere).ToList();
            var temps = air.SelectMany(s => byItem[s.Id]).Where(p => p.Role == "temperature").Select(Current).OfType<(double Value, DateTime? Ts)>().ToList();
            var hums = air.SelectMany(s => byItem[s.Id]).Where(p => p.Role == "humidity").Select(Current).OfType<(double Value, DateTime? Ts)>().ToList();
            var ts = temps.Concat(hums).Select(v => v.Ts).Where(t => t is not null).ToList();
            result[roomId] = new RoomEnvironment(roomId,
                temps.Count == 0 ? null : Math.Round(temps.Average(v => v.Value), 1),
                temps.Count == 0 ? null : Math.Round(temps.Max(v => v.Value), 1),
                hums.Count == 0 ? null : Math.Round(hums.Average(v => v.Value), 1),
                hums.Count == 0 ? null : Math.Round(hums.Max(v => v.Value), 1),
                mine.Count, ts.Count == 0 ? null : ts.Min());
        }
        return result;
    }
}
