using Dcim.Api.Common;
using Dcim.Api.Common.Errors;
using Dcim.Api.Database;
using Dcim.Api.Database.Entities;
using Dcim.Api.Modules.Power;
using Dcim.Api.Modules.Racks;
using Dcim.Api.Modules.Telemetry;
using Microsoft.EntityFrameworkCore;

namespace Dcim.Api.Modules.Dashboard;

/// <summary>
/// Dashboard aggregates (plan 13.1). Every read takes an optional location: that location and everything below it; none = all.
/// Live values come from the poller's cache, falling back to the last stored value.
/// </summary>
public sealed class DashboardService(DcimDbContext db, LatestValueCache cache, DerivedValues derived, RackService racks,
    PowerService power, QuestDbReader questDb, TimeProvider clock, Dcim.Api.Common.Security.LocationScope scope)
{
    private static readonly string[] UpsRoles = ["ups_mode", "ups_load_pct", "ups_battery_pct", "ups_runtime_min", "ups_output_kw", "ups_alarm"];
    private static readonly string[] GenRoles = ["gen_status", "gen_mode", "gen_fuel_pct", "gen_output_kw", "gen_battery_v", "gen_run_hours", "gen_alarm"];
    private static readonly string[] CracRoles = ["crac_status", "crac_supply_temp", "crac_return_temp", "crac_alarm"];
    private static readonly string[] FpduRoles = ["pdu_kw", "pdu_inlet_a", "pdu_voltage", "pdu_kwh"];
    private static readonly string[] Retired = [ItemStatuses.Storage, ItemStatuses.Archived];
    public const int HottestCount = 12;
    private const int TopCount = 12;
    /// <summary>As many points as one trend report takes.</summary>
    private const int ReportPoints = 20;

    private sealed record Scope(HashSet<long>? Locations, LocationIndex Index);

    private sealed record PointRow(long Id, long ItemId, string Role, string? Unit, double? LastValue, string? LastText, DateTime? LastTs, string Quality);

    private async Task<Scope> ScopeAsync(long? locationId, CancellationToken ct)
    {
        var index = await LocationIndex.LoadAsync(db, ct);
        var allowed = await scope.AllowedAsync(ct);
        if (locationId is not { } id) return new Scope(allowed, index);
        if (!index.Exists(id) || (allowed is not null && !allowed.Contains(id))) throw ApiException.NotFound("Location", id);
        var below = index.SelfAndDescendants(id);
        if (allowed is not null) below.IntersectWith(allowed);
        return new Scope(below, index);
    }

    private IQueryable<Item> ItemsIn(Scope s, bool activeOnly = true)
    {
        var q = db.Items.AsNoTracking();
        if (s.Locations is { } locs) q = q.Where(i => locs.Contains(i.LocationId));
        if (activeOnly) q = q.Where(i => !Retired.Contains(i.Status));
        return q;
    }

    private static string Room(Scope s, long locationId) => s.Index.Path(locationId).Split(" › ").Last();

    // ---------------------------------------------------------------- live values
    private async Task<ILookup<long, PointRow>> PointsAsync(IReadOnlyCollection<long> itemIds, IReadOnlyCollection<string> roles, CancellationToken ct) =>
        (await db.Points.AsNoTracking().Where(p => p.Enabled && itemIds.Contains(p.ItemId) && roles.Contains(p.Role))
            .Select(p => new PointRow(p.Id, p.ItemId, p.Role, p.Unit, p.LastValue, p.LastText, p.LastTs, p.Quality)).ToListAsync(ct))
        .ToLookup(p => p.ItemId);

    private LiveDto? Live(IEnumerable<PointRow> points, string role)
    {
        var p = points.FirstOrDefault(x => x.Role == role);
        if (p is null) return null;
        return cache.TryGet(p.Id, out var v)
            ? new LiveDto(p.Id, v.Value, v.Text, p.Unit, v.Ts, v.Quality)
            : new LiveDto(p.Id, p.LastValue, p.LastText, p.Unit, p.LastTs, p.Quality);
    }

    private async Task<Dictionary<long, string>> CommAsync(IReadOnlyCollection<long> itemIds, CancellationToken ct) =>
        (await db.DeviceConnections.AsNoTracking().Where(d => itemIds.Contains(d.ItemId) && d.Enabled).Select(d => new { d.ItemId, d.CommStatus }).ToListAsync(ct))
        .GroupBy(d => d.ItemId)
        .ToDictionary(g => g.Key, g => g.Any(d => d.CommStatus == "offline") ? "offline" : g.Any(d => d.CommStatus == "unknown") ? "unknown" : "online");

    private async Task<Dictionary<long, double>> RatingsAsync(IReadOnlyCollection<long> itemIds, CancellationToken ct) =>
        (await db.PowerEquipmentDetails.AsNoTracking().Where(p => itemIds.Contains(p.ItemId)).ToListAsync(ct))
        .Where(p => (p.RatingKw ?? p.RatingKva) is not null)
        .ToDictionary(p => p.ItemId, p => (p.RatingKw ?? p.RatingKva)!.Value);

    private async Task<List<Item>> ClassAsync(Scope s, string itemClass, CancellationToken ct) =>
        await ItemsIn(s).Where(i => i.ItemClass == itemClass).OrderBy(i => i.Name).ToListAsync(ct);

    private async Task<List<UpsTileDto>> UpsAsync(Scope s, CancellationToken ct)
    {
        var items = await ClassAsync(s, ItemClasses.Ups, ct);
        var ids = items.Select(i => i.Id).ToList();
        var pts = await PointsAsync(ids, UpsRoles, ct);
        var comm = await CommAsync(ids, ct);
        var rating = await RatingsAsync(ids, ct);
        return [.. items.Select(i => new UpsTileDto(i.Id, i.Name, Room(s, i.LocationId), comm.GetValueOrDefault(i.Id, "none"),
            Live(pts[i.Id], "ups_mode"), Live(pts[i.Id], "ups_load_pct"), Live(pts[i.Id], "ups_battery_pct"), Live(pts[i.Id], "ups_runtime_min"),
            Live(pts[i.Id], "ups_output_kw"), Live(pts[i.Id], "ups_alarm"), rating.TryGetValue(i.Id, out var r) ? r : null))];
    }

    private async Task<List<GeneratorTileDto>> GeneratorsAsync(Scope s, CancellationToken ct)
    {
        var items = await ClassAsync(s, ItemClasses.Generator, ct);
        var ids = items.Select(i => i.Id).ToList();
        var pts = await PointsAsync(ids, GenRoles, ct);
        var comm = await CommAsync(ids, ct);
        var rating = await RatingsAsync(ids, ct);
        return [.. items.Select(i => new GeneratorTileDto(i.Id, i.Name, Room(s, i.LocationId), comm.GetValueOrDefault(i.Id, "none"),
            Live(pts[i.Id], "gen_status"), Live(pts[i.Id], "gen_mode"), Live(pts[i.Id], "gen_fuel_pct"), Live(pts[i.Id], "gen_output_kw"),
            Live(pts[i.Id], "gen_battery_v"), Live(pts[i.Id], "gen_run_hours"), Live(pts[i.Id], "gen_alarm"), rating.TryGetValue(i.Id, out var r) ? r : null))];
    }

    private async Task<List<CoolingTileDto>> CoolingAsync(Scope s, CancellationToken ct)
    {
        var items = await ClassAsync(s, ItemClasses.Crac, ct);
        var ids = items.Select(i => i.Id).ToList();
        var pts = await PointsAsync(ids, CracRoles, ct);
        var comm = await CommAsync(ids, ct);
        return [.. items.Select(i => new CoolingTileDto(i.Id, i.Name, Room(s, i.LocationId), comm.GetValueOrDefault(i.Id, "none"),
            Live(pts[i.Id], "crac_status"), Live(pts[i.Id], "crac_supply_temp"), Live(pts[i.Id], "crac_return_temp"), Live(pts[i.Id], "crac_alarm")))];
    }

    private async Task<List<FloorPduTileDto>> FloorPdusAsync(Scope s, CancellationToken ct)
    {
        var items = await ClassAsync(s, ItemClasses.FloorPdu, ct);
        var ids = items.Select(i => i.Id).ToList();
        var pts = await PointsAsync(ids, FpduRoles, ct);
        var comm = await CommAsync(ids, ct);
        var rating = await RatingsAsync(ids, ct);
        return [.. items.Select(i => new FloorPduTileDto(i.Id, i.Name, Room(s, i.LocationId), comm.GetValueOrDefault(i.Id, "none"),
            Live(pts[i.Id], "pdu_kw"), Live(pts[i.Id], "pdu_inlet_a"), Live(pts[i.Id], "pdu_voltage"), Live(pts[i.Id], "pdu_kwh"),
            rating.TryGetValue(i.Id, out var r) ? r : null))];
    }

    // ---------------------------------------------------------------- racks and rooms
    private async Task<List<RackRowDto>> RacksAsync(Scope s, CancellationToken ct)
    {
        var cabinets = await ItemsIn(s).Where(i => i.ItemClass == ItemClasses.Cabinet).OrderBy(i => i.Name).Select(i => new { i.Id, i.LocationId }).ToListAsync(ct);
        var ids = cabinets.Select(c => c.Id).ToList();
        var rows = await (from c in db.CabinetDetails.AsNoTracking()
                          join r0 in db.Rows on c.RowId equals r0.Id into rj
                          from r in rj.DefaultIfEmpty()
                          where ids.Contains(c.ItemId)
                          select new { c.ItemId, RowName = r.Name }).ToDictionaryAsync(x => x.ItemId, x => x.RowName, ct);
        var live = await derived.RacksAsync(ids, ct);
        var summaries = await racks.SummariesAsync(ids, live, ct);
        var list = new List<RackRowDto>();
        foreach (var c in cabinets)
        {
            var m = summaries[c.Id];
            list.Add(new RackRowDto(c.Id, m.Name, c.LocationId, Room(s, c.LocationId), rows.GetValueOrDefault(c.Id),
                m.TotalU, m.UsedU, m.ReservedU, m.FreeU, m.LargestFreeBlockU, m.UsedPct,
                Math.Round(m.BudgetedW / 1000, 2), m.MeasuredKw, m.PowerLimitKw, m.BudgetPct,
                m.MeasuredKw is { } kw && m.PowerLimitKw is > 0 ? Math.Round(kw / m.PowerLimitKw.Value * 100, 1) : null,
                m.MaxInletC, m.WeightKg, m.MaxWeightKg, m.ItemCount));
        }
        return list;
    }

    private async Task<List<Location>> RoomsAsync(Scope s, CancellationToken ct)
    {
        var q = db.Locations.AsNoTracking().Where(l => l.Level == "room");
        if (s.Locations is { } locs) q = q.Where(l => locs.Contains(l.Id));
        return await q.OrderBy(l => l.Name).ToListAsync(ct);
    }

    private async Task<List<RoomEnvDto>> EnvironmentAsync(List<Location> rooms, CancellationToken ct)
    {
        var env = await derived.RoomsAsync([.. rooms.Select(r => r.Id)], ct);
        return [.. rooms.Where(r => env.TryGetValue(r.Id, out var e) && e.SensorCount > 0).Select(r =>
        {
            var e = env[r.Id];
            return new RoomEnvDto(r.Id, r.Name, r.SpaceType, e.AvgTempC, e.MaxTempC, e.AvgHumidityPct, e.MaxHumidityPct, e.SensorCount);
        })];
    }

    private async Task<DeviceCountsDto> DeviceCountsAsync(Scope s, CancellationToken ct)
    {
        var itemIds = ItemsIn(s, activeOnly: false).Select(i => i.Id);
        var devices = await db.DeviceConnections.AsNoTracking().Where(d => itemIds.Contains(d.ItemId)).Select(d => new { d.Enabled, d.CommStatus }).ToListAsync(ct);
        return new DeviceCountsDto(devices.Count,
            devices.Count(d => d.Enabled && d.CommStatus == "online"), devices.Count(d => d.Enabled && d.CommStatus == "offline"),
            devices.Count(d => d.Enabled && d.CommStatus == "unknown"), devices.Count(d => !d.Enabled));
    }

    /// <summary>Alarms of points and devices of items in scope (alarms are raised from phase 14 on).</summary>
    private sealed class ScopedAlarm
    {
        public long Id { get; init; }
        public string Severity { get; init; } = "";
        public string Kind { get; init; } = "";
        public string Message { get; init; } = "";
        public string State { get; init; } = "";
        public DateTime RaisedAt { get; init; }
        public bool Acknowledged { get; init; }
        public long? ItemId { get; init; }
    }

    private IQueryable<ScopedAlarm> AlarmsIn(Scope s)
    {
        var itemIds = ItemsIn(s, activeOnly: false).Select(i => i.Id);
        return from a in db.Alarms.AsNoTracking()
               join p0 in db.Points on a.PointId equals p0.Id into pj
               from p in pj.DefaultIfEmpty()
               join d0 in db.DeviceConnections on a.DeviceConnectionId equals d0.Id into dj
               from d in dj.DefaultIfEmpty()
               let itemId = p != null ? (long?)p.ItemId : d != null ? (long?)d.ItemId : null
               where itemId != null && itemIds.Contains(itemId.Value)
               select new ScopedAlarm
               {
                   Id = a.Id, Severity = a.Severity, Kind = a.Kind, Message = a.Message, State = a.State, RaisedAt = a.RaisedAt,
                   Acknowledged = a.AcknowledgedAt != null, ItemId = itemId,
               };
    }

    private async Task<AlarmCountsDto> AlarmCountsAsync(Scope s, CancellationToken ct)
    {
        var active = await AlarmsIn(s).Where(x => x.State == "active").Select(x => new { x.Severity, Ack = x.Acknowledged }).ToListAsync(ct);
        var any = await db.Alarms.AnyAsync(ct);
        return new AlarmCountsDto(active.Count, active.Count(a => a.Severity == "critical"), active.Count(a => a.Severity == "warning"), active.Count(a => !a.Ack), any);
    }

    // ---------------------------------------------------------------- pages
    public async Task<OverviewDto> OverviewAsync(long? locationId, CancellationToken ct)
    {
        var s = await ScopeAsync(locationId, ct);
        var rackRows = await RacksAsync(s, ct);
        var ups = await UpsAsync(s, ct);
        var measured = rackRows.Where(r => r.MeasuredKw is not null).Select(r => r.MeasuredKw!.Value).ToList();
        var limits = rackRows.Where(r => r.LimitKw is not null).Select(r => r.LimitKw!.Value).ToList();
        var totalU = rackRows.Sum(r => r.TotalU);
        var usedU = rackRows.Sum(r => r.UsedU);
        return new OverviewDto(
            ups, await GeneratorsAsync(s, ct), await CoolingAsync(s, ct),
            rackRows.Count, await ItemsIn(s).CountAsync(ct), totalU, usedU, totalU == 0 ? 0 : Math.Round(100.0 * usedU / totalU, 1),
            Math.Round(rackRows.Sum(r => r.BudgetKw), 2), measured.Count == 0 ? null : Math.Round(measured.Sum(), 2), limits.Count == 0 ? null : Math.Round(limits.Sum(), 1),
            await DeviceCountsAsync(s, ct), await AlarmCountsAsync(s, ct),
            await EnvironmentAsync(await RoomsAsync(s, ct), ct),
            [.. rackRows.Where(r => r.MaxInletC is not null).OrderByDescending(r => r.MaxInletC).Take(HottestCount)],
            clock.GetUtcNow().UtcDateTime);
    }

    public async Task<InventoryDto> InventoryAsync(long? locationId, CancellationToken ct)
    {
        var s = await ScopeAsync(locationId, ct);
        var items = await ItemsIn(s, activeOnly: false).Select(i => new { i.ItemClass, i.Status, i.LocationId, i.ModelId }).ToListAsync(ct);
        var models = await (from m in db.Models.AsNoTracking() join k in db.Makes on m.MakeId equals k.Id select new { m.Id, Model = m.Name, m.MakeId, Make = k.Name }).ToDictionaryAsync(x => x.Id, ct);
        var deviceRows = await db.DeviceConnections.AsNoTracking().Where(d => ItemsIn(s, false).Select(i => i.Id).Contains(d.ItemId)).Select(d => d.Protocol).ToListAsync(ct);

        static List<CountDto> Count<T>(IEnumerable<T> rows, Func<T, string> key) =>
            [.. rows.GroupBy(key).Select(g => new CountDto(g.Key, g.Count())).OrderByDescending(c => c.Count).ThenBy(c => c.Key)];

        var known = items.Where(i => i.ModelId is not null && models.ContainsKey(i.ModelId.Value)).Select(i => models[i.ModelId!.Value]).ToList();
        static List<CountDto> Top(IEnumerable<CountDto> rows) => [.. rows.OrderByDescending(c => c.Count).ThenBy(c => c.Key).Take(TopCount)];

        var classStatus = items.GroupBy(i => i.ItemClass).OrderBy(g => Array.IndexOf(ItemClasses.All, g.Key)).Select(g => new ClassStatusDto(g.Key,
            g.Count(i => i.Status == ItemStatuses.Planned), g.Count(i => i.Status == ItemStatuses.Installed), g.Count(i => i.Status == ItemStatuses.PoweredOff),
            g.Count(i => i.Status == ItemStatuses.Storage), g.Count(i => i.Status == ItemStatuses.Archived))).ToList();

        return new InventoryDto(items.Count,
            Count(items, i => i.ItemClass), Count(items, i => i.Status), 
            [.. items.GroupBy(i => i.LocationId).Select(g => new CountDto(Room(s, g.Key), g.Count(), g.Key)).OrderByDescending(c => c.Count).ThenBy(c => c.Key)],
            Top(known.GroupBy(m => m.MakeId).Select(g => new CountDto(g.First().Make, g.Count(), g.Key))),
            Top(known.GroupBy(m => m.Id).Select(g => new CountDto(g.First().Model, g.Count(), g.Key))),
            classStatus, Count(deviceRows, p => p), await DeviceCountsAsync(s, ct));
    }

    public async Task<SpaceDto> SpaceAsync(long? locationId, CancellationToken ct)
    {
        var s = await ScopeAsync(locationId, ct);
        var rackRows = await RacksAsync(s, ct);
        var rooms = rackRows.GroupBy(r => (r.RoomId, r.Room)).OrderBy(g => g.Key.Room).Select(g =>
        {
            var total = g.Sum(r => r.TotalU);
            var used = g.Sum(r => r.UsedU);
            var limits = g.Where(r => r.LimitKw is not null).ToList();
            return new RoomSpaceDto(g.Key.RoomId, g.Key.Room, g.Count(), total, used, g.Sum(r => r.ReservedU), g.Sum(r => r.FreeU - r.ReservedU),
                total == 0 ? 0 : Math.Round(100.0 * used / total, 1), Math.Round(g.Sum(r => r.BudgetKw), 2), limits.Count == 0 ? null : Math.Round(limits.Sum(r => r.LimitKw!.Value), 1));
        }).ToList();
        var totalU = rackRows.Sum(r => r.TotalU);
        var usedU = rackRows.Sum(r => r.UsedU);
        return new SpaceDto(totalU, usedU, rackRows.Sum(r => r.ReservedU), rackRows.Sum(r => r.FreeU - r.ReservedU),
            totalU == 0 ? 0 : Math.Round(100.0 * usedU / totalU, 1), rooms, rackRows);
    }

    public async Task<PowerDashDto> PowerAsync(long? locationId, CancellationToken ct)
    {
        var s = await ScopeAsync(locationId, ct);
        var rackRows = await RacksAsync(s, ct);
        var measured = rackRows.Where(r => r.MeasuredKw is not null).Select(r => r.MeasuredKw!.Value).ToList();
        var limits = rackRows.Where(r => r.LimitKw is not null).Select(r => r.LimitKw!.Value).ToList();
        var warnings = await power.WarningsAsync(locationId, ct);
        return new PowerDashDto(await UpsAsync(s, ct), await GeneratorsAsync(s, ct), await FloorPdusAsync(s, ct),
            Math.Round(rackRows.Sum(r => r.BudgetKw), 2), measured.Count == 0 ? null : Math.Round(measured.Sum(), 2), limits.Count == 0 ? null : Math.Round(limits.Sum(), 1),
            rackRows, warnings.Count);
    }

    /// <summary>Measured load of the racks over time: per bucket the mean of each rack PDU, added up. Same PDUs as the measured load now.</summary>
    public async Task<PowerTrendDto> PowerTrendAsync(long? locationId, int hours, CancellationToken ct)
    {
        if (hours is < 1 or > 24 * 31) throw ApiException.Invalid("hours", "Hours must be 1–744.");
        var s = await ScopeAsync(locationId, ct);
        // a minute can miss a PDU, which would show as a drop in the sum: five minutes hold several polls of each
        var range = TimeSpan.FromHours(hours);
        var bucket = range <= TimeSpan.FromHours(6) ? "5m" : TrendBuckets.For(range);
        // whole buckets only: the one being filled now would be too low
        var width = TrendBuckets.Allowed[bucket].Ticks;
        var to = new DateTime(clock.GetUtcNow().UtcTicks / width * width, DateTimeKind.Utc);
        var from = to - range;
        var racksIn = ItemsIn(s).Where(i => i.ItemClass == ItemClasses.Cabinet).Select(i => i.Id);
        var ids = await (from p in db.Points.AsNoTracking()
                         join i in db.Items on p.ItemId equals i.Id
                         where p.Enabled && p.Role == "pdu_kw" && i.CabinetId != null && racksIn.Contains(i.CabinetId.Value)
                         select p.Id).ToListAsync(ct);
        var sums = await questDb.SumTrendAsync(ids, from, to, bucket, ct);
        return new PowerTrendDto(from, to, bucket, [.. sums.Select(v => new PowerTrendValueDto(v.Ts, Math.Round(v.Sum, 2)))]);
    }

    /// <summary>Room temperature / humidity now, rack inlets, cooling units, and per-room trends (average of the room's sensors, rack rears and fenced yards left out).</summary>
    public async Task<EnvironmentDto> EnvironmentAsync(long? locationId, int hours, CancellationToken ct)
    {
        if (hours is < 1 or > 24 * 31) throw ApiException.Invalid("hours", "Hours must be 1–744.");
        var s = await ScopeAsync(locationId, ct);
        var rooms = await RoomsAsync(s, ct);
        var env = await EnvironmentAsync(rooms, ct);
        var to = clock.GetUtcNow().UtcDateTime;
        var from = to.AddHours(-hours);
        var bucket = TrendBuckets.For(to - from);

        var roomIds = env.Select(e => e.LocationId).ToList();
        var rear = SensorPlaces.RearIds(db);
        var outdoors = SensorPlaces.OutdoorIds(db);
        var sensors = await db.Items.AsNoTracking().Where(i => i.ItemClass == ItemClasses.Sensor && roomIds.Contains(i.LocationId) && i.Status != ItemStatuses.Archived
                && !rear.Contains(i.Id) && !outdoors.Contains(i.Id))
            .Select(i => new { i.Id, i.LocationId, i.Name, InRoom = i.CabinetId == null }).ToListAsync(ct);
        var sensorIds = sensors.Select(x => x.Id).ToList();
        var points = await db.Points.AsNoTracking().Where(p => p.Enabled && sensorIds.Contains(p.ItemId) && (p.Role == "temperature" || p.Role == "humidity"))
            .Select(p => new { p.Id, p.ItemId, p.Role }).ToListAsync(ct);
        var roomOf = sensors.ToDictionary(x => x.Id, x => x.LocationId);
        var order = sensors.OrderByDescending(x => x.InRoom).ThenBy(x => x.Name).Select((x, i) => (x.Id, i)).ToDictionary(x => x.Id, x => x.i);
        List<long> ToReport(string role) => [.. points.Where(p => p.Role == role).OrderBy(p => order[p.ItemId]).Take(ReportPoints).Select(p => p.Id)];

        var trends = new List<RoomTrendDto>();
        foreach (var room in env)
        {
            var mine = points.Where(p => roomOf[p.ItemId] == room.LocationId).ToList();
            var t = await questDb.GroupTrendAsync([.. mine.Where(p => p.Role == "temperature").Select(p => p.Id)], from, to, bucket, ct);
            var h = await questDb.GroupTrendAsync([.. mine.Where(p => p.Role == "humidity").Select(p => p.Id)], from, to, bucket, ct);
            trends.Add(new RoomTrendDto(room.LocationId, room.Name,
                [.. t.Select(b => new TrendValueDto(b.Ts, Math.Round(b.Avg, 2), b.Min, b.Max))],
                [.. h.Select(b => new TrendValueDto(b.Ts, Math.Round(b.Avg, 2), b.Min, b.Max))]));
        }

        var rackRows = await RacksAsync(s, ct);
        return new EnvironmentDto(env, [.. rackRows.OrderByDescending(r => r.MaxInletC ?? double.MinValue)], await CoolingAsync(s, ct), from, to, bucket, trends,
            ToReport("temperature"), ToReport("humidity"));
    }

    public async Task<AlarmsDashDto> AlarmsAsync(long? locationId, CancellationToken ct)
    {
        var s = await ScopeAsync(locationId, ct);
        var counts = await AlarmCountsAsync(s, ct);
        var active = await AlarmsIn(s).Where(x => x.State == "active").OrderByDescending(x => x.RaisedAt).Take(50).ToListAsync(ct);
        var itemIds = active.Where(a => a.ItemId is not null).Select(a => a.ItemId!.Value).Distinct().ToList();
        var items = await db.Items.AsNoTracking().Where(i => itemIds.Contains(i.Id)).Select(i => new { i.Id, i.Name, i.LocationId }).ToDictionaryAsync(i => i.Id, ct);
        var byRoom = active.Where(a => a.ItemId is not null && items.ContainsKey(a.ItemId.Value)).GroupBy(a => Room(s, items[a.ItemId!.Value].LocationId))
            .Select(g => new CountDto(g.Key, g.Count())).OrderByDescending(c => c.Count).ToList();
        return new AlarmsDashDto(counts, byRoom, [.. active.Select(a => new AlarmRowDto(a.Id, a.Severity, a.Kind, a.Message,
            a.ItemId is { } id && items.TryGetValue(id, out var it) ? it.Name : null, a.ItemId, a.RaisedAt, a.Acknowledged))]);
    }
}
