using System.Globalization;
using System.Text;
using Dcim.Api.Common;
using Dcim.Api.Common.Errors;
using Dcim.Api.Database;
using Dcim.Api.Database.Entities;
using Microsoft.EntityFrameworkCore;

namespace Dcim.Api.Modules.Telemetry;

public record LatestPointDto(long PointId, long ItemId, string ItemName, string ItemClass, string Name, string Role,
    double? Value, string? Text, string? Unit, DateTime? Ts, string Quality);

public record RackLiveDto(long CabinetId, string Name, double? MeasuredKw, double? MeasuredAmps, double? PowerLimitKw, double? MeasuredPct,
    double? MaxInletC);

public record RoomEnvironmentDto(long LocationId, string Name, double? AvgTempC, double? MaxTempC, double? AvgHumidityPct,
    double? MaxHumidityPct, int SensorCount);

public record LatestDto(IReadOnlyList<LatestPointDto> Points, IReadOnlyList<RackLiveDto> Racks, IReadOnlyList<RoomEnvironmentDto> Rooms,
    DateTime GeneratedAt);

public record TrendPointDto(DateTime Ts, double Avg, double Min, double Max);

public record TrendSeriesDto(long PointId, long ItemId, string ItemName, string Name, string Role, string? Unit, IReadOnlyList<TrendPointDto> Values);

public record TrendDto(DateTime From, DateTime To, string Bucket, IReadOnlyList<TrendSeriesDto> Series);

public sealed class TelemetryService(DcimDbContext db, LatestValueCache cache, DerivedValues derived, QuestDbReader questDb, TimeProvider clock)
{
    public const int MaxTrendPoints = 20;
    public const int MaxExportPoints = 100;

    private sealed record Meta(long Id, long ItemId, string ItemName, string ItemClass, string Name, string Role, string? Unit,
        double? LastValue, string? LastText, DateTime? LastTs, string Quality);

    private IQueryable<Meta> PointMeta(IQueryable<Point> q) =>
        from p in q
        join i in db.Items on p.ItemId equals i.Id
        select new Meta(p.Id, p.ItemId, i.Name, i.ItemClass, p.Name, p.Role, p.Unit, p.LastValue, p.LastText, p.LastTs, p.Quality);

    /// <summary>Latest values from the poller's cache, plus derived rack and room values. Give a location (all below it) or item ids.</summary>
    public async Task<LatestDto> LatestAsync(long? locationId, IReadOnlyList<long> itemIds, CancellationToken ct)
    {
        if (locationId is null && itemIds.Count == 0)
            throw ApiException.Invalid("locationId", "Give locationId or itemIds.");

        HashSet<long> items;
        var roomIds = new List<long>();
        if (locationId is { } loc)
        {
            var index = await LocationIndex.LoadAsync(db, ct);
            if (!index.Exists(loc)) throw ApiException.NotFound("Location", loc);
            var locations = index.SelfAndDescendants(loc);
            items = [.. await db.Items.AsNoTracking().Where(i => locations.Contains(i.LocationId)).Select(i => i.Id).ToListAsync(ct)];
            roomIds = await db.Locations.AsNoTracking().Where(l => locations.Contains(l.Id) && l.Level == "room").Select(l => l.Id).ToListAsync(ct);
        }
        else items = [.. itemIds];
        items.UnionWith(itemIds);

        var meta = await PointMeta(db.Points.AsNoTracking().Where(p => p.Enabled && items.Contains(p.ItemId))).ToListAsync(ct);
        var points = meta.OrderBy(m => m.ItemName, StringComparer.OrdinalIgnoreCase).ThenBy(m => m.Id).Select(m =>
            cache.TryGet(m.Id, out var v)
                ? new LatestPointDto(m.Id, m.ItemId, m.ItemName, m.ItemClass, m.Name, m.Role, v.Value, v.Text, m.Unit, v.Ts, v.Quality)
                : new LatestPointDto(m.Id, m.ItemId, m.ItemName, m.ItemClass, m.Name, m.Role, m.LastValue, m.LastText, m.Unit, m.LastTs, m.Quality))
            .ToList();

        var cabinets = await (from i in db.Items.AsNoTracking()
                              join c0 in db.CabinetDetails on i.Id equals c0.ItemId into cj
                              from c in cj.DefaultIfEmpty()
                              where items.Contains(i.Id) && i.ItemClass == ItemClasses.Cabinet
                              select new { i.Id, i.Name, Limit = (double?)c.PowerLimitKw }).ToListAsync(ct);
        var live = await derived.RacksAsync([.. cabinets.Select(c => c.Id)], ct);
        var racks = cabinets.OrderBy(c => c.Name, StringComparer.OrdinalIgnoreCase).Select(c =>
        {
            var l = live.GetValueOrDefault(c.Id);
            return new RackLiveDto(c.Id, c.Name, l?.MeasuredKw, l?.MeasuredAmps, c.Limit,
                l?.MeasuredKw is { } kw && c.Limit is > 0 ? Math.Round(kw / c.Limit.Value * 100, 1) : null, l?.MaxInletC);
        }).ToList();

        var roomNames = await db.Locations.AsNoTracking().Where(l => roomIds.Contains(l.Id)).ToDictionaryAsync(l => l.Id, l => l.Name, ct);
        var env = await derived.RoomsAsync(roomIds, ct);
        var rooms = env.Values.OrderBy(e => roomNames[e.LocationId], StringComparer.OrdinalIgnoreCase)
            .Select(e => new RoomEnvironmentDto(e.LocationId, roomNames[e.LocationId], e.AvgTempC, e.MaxTempC, e.AvgHumidityPct, e.MaxHumidityPct, e.SensorCount))
            .ToList();

        return new LatestDto(points, racks, rooms, clock.GetUtcNow().UtcDateTime);
    }

    private (DateTime From, DateTime To) Range(DateTime? from, DateTime? to)
    {
        var end = (to ?? clock.GetUtcNow().UtcDateTime).ToUniversalTime();
        var start = (from ?? end.AddHours(-1)).ToUniversalTime();
        if (start >= end) throw ApiException.Invalid("from", "from must be before to.");
        return (start, end);
    }

    private async Task<List<Meta>> PointsAsync(IReadOnlyList<long> pointIds, int max, CancellationToken ct)
    {
        if (pointIds.Count == 0) throw ApiException.Invalid("pointIds", "Give at least one point id.");
        if (pointIds.Count > max) throw ApiException.Invalid("pointIds", $"At most {max} points at a time.");
        var ids = pointIds.Distinct().ToList();
        var meta = await PointMeta(db.Points.AsNoTracking().Where(p => ids.Contains(p.Id))).ToListAsync(ct);
        var missing = ids.Except(meta.Select(m => m.Id)).ToList();
        if (missing.Count > 0) throw ApiException.NotFound("Point", string.Join(", ", missing));
        return [.. ids.Select(id => meta.Single(m => m.Id == id))];
    }

    /// <summary>avg/min/max per bucket. The bucket follows the range unless one is given (1m, 5m, 10m, 15m, 30m, 1h, 6h, 1d).</summary>
    public async Task<TrendDto> TrendAsync(IReadOnlyList<long> pointIds, DateTime? from, DateTime? to, string? bucket, CancellationToken ct)
    {
        var (start, end) = Range(from, to);
        var size = string.IsNullOrWhiteSpace(bucket) ? TrendBuckets.For(end - start) : bucket.Trim();
        if (!TrendBuckets.Allowed.TryGetValue(size, out var span))
            throw ApiException.Invalid("bucket", "Bucket must be one of " + string.Join(", ", TrendBuckets.Allowed.Keys) + ".");
        if ((end - start) / span > TrendBuckets.MaxBuckets)
            throw ApiException.Invalid("bucket", $"That range needs more than {TrendBuckets.MaxBuckets:N0} buckets; use a larger bucket.");

        var meta = await PointsAsync(pointIds, MaxTrendPoints, ct);
        var series = new List<TrendSeriesDto>();
        foreach (var m in meta)
        {
            var rows = await questDb.TrendAsync(m.Id, start, end, size, ct);
            series.Add(new TrendSeriesDto(m.Id, m.ItemId, m.ItemName, m.Name, m.Role, m.Unit,
                [.. rows.Select(r => new TrendPointDto(r.Ts, r.Avg, r.Min, r.Max))]));
        }
        return new TrendDto(start, end, size, series);
    }

    /// <summary>Raw stored values as CSV (UTC timestamps, invariant numbers), written straight to the response.</summary>
    public async Task ExportCsvAsync(IReadOnlyList<long> pointIds, DateTime? from, DateTime? to, Stream output, CancellationToken ct)
    {
        var (start, end) = Range(from, to);
        var meta = (await PointsAsync(pointIds, MaxExportPoints, ct)).ToDictionary(m => m.Id);
        await using var writer = new StreamWriter(output, new UTF8Encoding(true), 64 * 1024, leaveOpen: true);
        await writer.WriteLineAsync("Timestamp (UTC),Item,Point,Role,Value,Unit");
        await foreach (var v in questDb.RawAsync([.. meta.Keys], start, end, ct))
        {
            var m = meta[v.PointId];
            await writer.WriteLineAsync(string.Join(',',
                v.Ts.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture), Csv(m.ItemName), Csv(m.Name), Csv(m.Role),
                v.Value.ToString("0.######", CultureInfo.InvariantCulture), Csv(m.Unit ?? "")));
        }
        await writer.FlushAsync(ct);
    }

    /// <summary>Quotes a CSV field and stops spreadsheet formula injection.</summary>
    private static string Csv(string s)
    {
        if (s.Length > 0 && s[0] is '=' or '+' or '-' or '@' or '\t' or '\r') s = "'" + s;
        return s.IndexOfAny([',', '"', '\n', '\r']) >= 0 ? "\"" + s.Replace("\"", "\"\"") + "\"" : s;
    }
}
