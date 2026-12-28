using System.Runtime.CompilerServices;
using Npgsql;
using NpgsqlTypes;

namespace Dcim.Api.Modules.Telemetry;

public sealed record TrendBucket(DateTime Ts, double Avg, double Min, double Max, long Count);

public sealed record SumBucket(DateTime Ts, double Sum);

public sealed record RawValue(DateTime Ts, long PointId, double Value);

/// <summary>Reads `point_values` over QuestDB's PG wire. The table name comes from the writer, so tests read their own table.</summary>
public sealed class QuestDbReader(IConfiguration config, TelemetryWriter writer)
{
    private string Table => writer.Table;

    /// <summary>QuestDB timestamps are UTC without a zone; Npgsql only binds Unspecified DateTimes to `timestamp`.</summary>
    private static DateTime Plain(DateTime utc) => DateTime.SpecifyKind(utc.ToUniversalTime(), DateTimeKind.Unspecified);

    private NpgsqlConnection Connection() =>
        new(config.GetConnectionString("QuestDbPg") ?? throw new InvalidOperationException("ConnectionStrings:QuestDbPg is not set"));

    /// <summary>avg/min/max per bucket for one point. <paramref name="bucket"/> must come from <see cref="TrendBuckets"/>.</summary>
    public async Task<List<TrendBucket>> TrendAsync(long pointId, DateTime fromUtc, DateTime toUtc, string bucket, CancellationToken ct)
    {
        if (!TrendBuckets.Allowed.ContainsKey(bucket)) throw new ArgumentException($"Unknown bucket {bucket}.", nameof(bucket));
        await using var conn = Connection();
        await conn.OpenAsync(ct);
        await using var cmd = new NpgsqlCommand($"""
            SELECT ts, avg(value), min(value), max(value), count()
            FROM {Table}
            WHERE point_id = @id AND ts >= @from_utc AND ts < @to_utc
            SAMPLE BY {bucket} ALIGN TO CALENDAR
            """, conn);
        cmd.Parameters.Add(new NpgsqlParameter("id", NpgsqlDbType.Integer) { Value = checked((int)pointId) });
        cmd.Parameters.Add(new NpgsqlParameter("from_utc", NpgsqlDbType.Timestamp) { Value = Plain(fromUtc) });
        cmd.Parameters.Add(new NpgsqlParameter("to_utc", NpgsqlDbType.Timestamp) { Value = Plain(toUtc) });
        var list = new List<TrendBucket>();
        try
        {
            await using var reader = await cmd.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
                list.Add(new TrendBucket(DateTime.SpecifyKind(reader.GetDateTime(0), DateTimeKind.Utc),
                    Math.Round(reader.GetDouble(1), 4), reader.GetDouble(2), reader.GetDouble(3), reader.GetInt64(4)));
        }
        catch (PostgresException e) when (e.MessageText.Contains("does not exist", StringComparison.OrdinalIgnoreCase)) { }
        return list;
    }

    /// <summary>avg/min/max per bucket across several points together (e.g. every temperature sensor of a room).</summary>
    public async Task<List<TrendBucket>> GroupTrendAsync(IReadOnlyCollection<long> pointIds, DateTime fromUtc, DateTime toUtc, string bucket, CancellationToken ct)
    {
        if (!TrendBuckets.Allowed.ContainsKey(bucket)) throw new ArgumentException($"Unknown bucket {bucket}.", nameof(bucket));
        if (pointIds.Count == 0) return [];
        var ids = string.Join(",", pointIds.Distinct().Select(id => checked((int)id).ToString(System.Globalization.CultureInfo.InvariantCulture)));
        await using var conn = Connection();
        await conn.OpenAsync(ct);
        await using var cmd = new NpgsqlCommand($"""
            SELECT ts, avg(value), min(value), max(value), count()
            FROM {Table}
            WHERE point_id IN ({ids}) AND ts >= @from_utc AND ts < @to_utc
            SAMPLE BY {bucket} ALIGN TO CALENDAR
            """, conn);
        cmd.Parameters.Add(new NpgsqlParameter("from_utc", NpgsqlDbType.Timestamp) { Value = Plain(fromUtc) });
        cmd.Parameters.Add(new NpgsqlParameter("to_utc", NpgsqlDbType.Timestamp) { Value = Plain(toUtc) });
        var list = new List<TrendBucket>();
        try
        {
            await using var reader = await cmd.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
                list.Add(new TrendBucket(DateTime.SpecifyKind(reader.GetDateTime(0), DateTimeKind.Utc),
                    Math.Round(reader.GetDouble(1), 4), reader.GetDouble(2), reader.GetDouble(3), reader.GetInt64(4)));
        }
        catch (PostgresException e) when (e.MessageText.Contains("does not exist", StringComparison.OrdinalIgnoreCase)) { }
        return list;
    }

    /// <summary>Per bucket the average of each point, added up over the points (e.g. the load of every rack PDU of a room).</summary>
    public async Task<List<SumBucket>> SumTrendAsync(IReadOnlyCollection<long> pointIds, DateTime fromUtc, DateTime toUtc, string bucket, CancellationToken ct)
    {
        if (!TrendBuckets.Allowed.ContainsKey(bucket)) throw new ArgumentException($"Unknown bucket {bucket}.", nameof(bucket));
        if (pointIds.Count == 0) return [];
        var ids = string.Join(",", pointIds.Distinct().Select(id => checked((int)id).ToString(System.Globalization.CultureInfo.InvariantCulture)));
        await using var conn = Connection();
        await conn.OpenAsync(ct);
        await using var cmd = new NpgsqlCommand($"""
            SELECT ts, sum(mean) FROM (
                SELECT ts, point_id, avg(value) mean
                FROM {Table}
                WHERE point_id IN ({ids}) AND ts >= @from_utc AND ts < @to_utc
                SAMPLE BY {bucket} ALIGN TO CALENDAR
            ) ORDER BY ts
            """, conn);
        cmd.Parameters.Add(new NpgsqlParameter("from_utc", NpgsqlDbType.Timestamp) { Value = Plain(fromUtc) });
        cmd.Parameters.Add(new NpgsqlParameter("to_utc", NpgsqlDbType.Timestamp) { Value = Plain(toUtc) });
        var list = new List<SumBucket>();
        try
        {
            await using var reader = await cmd.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
                list.Add(new SumBucket(DateTime.SpecifyKind(reader.GetDateTime(0), DateTimeKind.Utc), reader.GetDouble(1)));
        }
        catch (PostgresException e) when (e.MessageText.Contains("does not exist", StringComparison.OrdinalIgnoreCase)) { }
        return list;
    }

    /// <summary>Every stored value of the points in the range, oldest first.</summary>
    public async IAsyncEnumerable<RawValue> RawAsync(IReadOnlyList<long> pointIds, DateTime fromUtc, DateTime toUtc,
        [EnumeratorCancellation] CancellationToken ct)
    {
        await using var conn = Connection();
        await conn.OpenAsync(ct);
        var ids = string.Join(", ", pointIds.Select((_, i) => $"@p{i}"));
        await using var cmd = new NpgsqlCommand($"""
            SELECT ts, point_id, value FROM {Table}
            WHERE point_id IN ({ids}) AND ts >= @from_utc AND ts < @to_utc
            ORDER BY ts
            """, conn);
        for (var i = 0; i < pointIds.Count; i++)
            cmd.Parameters.Add(new NpgsqlParameter($"p{i}", NpgsqlDbType.Integer) { Value = checked((int)pointIds[i]) });
        cmd.Parameters.Add(new NpgsqlParameter("from_utc", NpgsqlDbType.Timestamp) { Value = Plain(fromUtc) });
        cmd.Parameters.Add(new NpgsqlParameter("to_utc", NpgsqlDbType.Timestamp) { Value = Plain(toUtc) });

        NpgsqlDataReader reader;
        try { reader = await cmd.ExecuteReaderAsync(ct); }
        catch (PostgresException e) when (e.MessageText.Contains("does not exist", StringComparison.OrdinalIgnoreCase)) { yield break; }
        await using (reader)
            while (await reader.ReadAsync(ct))
                yield return new RawValue(DateTime.SpecifyKind(reader.GetDateTime(0), DateTimeKind.Utc), reader.GetInt32(1), reader.GetDouble(2));
    }

    /// <summary>Day partitions of `point_values`, oldest first (name = yyyy-MM-dd).</summary>
    public async Task<List<string>> PartitionsAsync(CancellationToken ct)
    {
        await using var conn = Connection();
        await conn.OpenAsync(ct);
        await using var cmd = new NpgsqlCommand($"SELECT name FROM table_partitions('{Table}') ORDER BY minTimestamp", conn);
        var names = new List<string>();
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct)) names.Add(reader.GetString(0));
        return names;
    }

    /// <summary>Drops whole day partitions older than <paramref name="cutoffUtc"/> (the current day is never dropped).</summary>
    public async Task DropPartitionsBeforeAsync(DateTime cutoffUtc, CancellationToken ct)
    {
        await using var conn = Connection();
        await conn.OpenAsync(ct);
        var day = cutoffUtc.ToString("yyyy-MM-ddTHH:mm:ss.ffffffZ", System.Globalization.CultureInfo.InvariantCulture);
        await using var cmd = new NpgsqlCommand($"ALTER TABLE {Table} DROP PARTITION WHERE ts < '{day}'", conn);
        await cmd.ExecuteNonQueryAsync(ct);
    }
}

/// <summary>SAMPLE BY bucket for a time range: ≤ 6 h → 1 m, ≤ 3 d → 10 m, ≤ 31 d → 1 h, else 1 d.</summary>
public static class TrendBuckets
{
    public static readonly Dictionary<string, TimeSpan> Allowed = new()
    {
        ["1m"] = TimeSpan.FromMinutes(1), ["5m"] = TimeSpan.FromMinutes(5), ["10m"] = TimeSpan.FromMinutes(10),
        ["15m"] = TimeSpan.FromMinutes(15), ["30m"] = TimeSpan.FromMinutes(30), ["1h"] = TimeSpan.FromHours(1),
        ["6h"] = TimeSpan.FromHours(6), ["1d"] = TimeSpan.FromDays(1),
    };

    public const int MaxBuckets = 10_000;

    public static string For(TimeSpan range) =>
        range <= TimeSpan.FromHours(6) ? "1m" :
        range <= TimeSpan.FromDays(3) ? "10m" :
        range <= TimeSpan.FromDays(31) ? "1h" : "1d";
}
