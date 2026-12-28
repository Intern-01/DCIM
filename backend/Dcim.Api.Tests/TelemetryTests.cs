using System.Net;
using Dcim.Api.Database.Entities;
using Dcim.Api.Modules.Collection;
using Dcim.Api.Modules.Telemetry;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using QuestDB;

namespace Dcim.Api.Tests;

public class TrendBucketTests
{
    [Theory]
    [InlineData(1, "1m")]
    [InlineData(6, "1m")]
    [InlineData(7, "10m")]
    [InlineData(72, "10m")]
    [InlineData(73, "1h")]
    [InlineData(31 * 24, "1h")]
    [InlineData(32 * 24, "1d")]
    public void Bucket_follows_the_range(int hours, string bucket) => Assert.Equal(bucket, TrendBuckets.For(TimeSpan.FromHours(hours)));
}

[Collection(ApiCollection.Name)]
public class TelemetryTests(DcimApiFactory factory, SimulatorFixture sim) : IClassFixture<SimulatorFixture>
{
    private readonly TestApi api = new(factory.CreateClient());
    private static CancellationToken Ct => TestApi.Ct;
    private const string QuestPg = "Host=127.0.0.1;Port=8822;Database=qdb;Username=admin;Password=quest;Server Compatibility Mode=NoTypeLoading";
    private const string QuestIlp = "http::addr=127.0.0.1:9010;username=admin;password=quest;auto_flush=off;";

    private TelemetryWriter Writer => factory.Services.GetRequiredService<TelemetryWriter>();

    private async Task<long> CountAsync(string where)
    {
        await using var conn = new NpgsqlConnection(QuestPg);
        await conn.OpenAsync(Ct);
        await using var cmd = new NpgsqlCommand($"SELECT count() FROM {Writer.Table} WHERE {where}", conn);
        return (long)(await cmd.ExecuteScalarAsync(Ct))!;
    }

    private static async Task WriteAsync(long pointId, IEnumerable<(DateTime Ts, double Value)> rows)
    {
        using var sender = Sender.New(QuestIlp);
        foreach (var (ts, value) in rows)
            await sender.Table("point_values_test").Column("point_id", pointId).Column("value", value).AtAsync(ts, Ct);
        await sender.SendAsync(Ct);
    }

    /// <summary>WAL tables apply writes a moment later; wait until the condition holds.</summary>
    private static async Task EventuallyAsync(Func<Task<bool>> condition, string what)
    {
        for (var i = 0; i < 100; i++)
        {
            if (await condition()) return;
            await Task.Delay(200, Ct);
        }
        Assert.Fail($"Timed out waiting for {what}.");
    }

    private async Task<(long Device, long Point, long Item)> PointAsync(string itemName)
    {
        var (_, room) = await api.RoomAsync();
        var make = await api.MakeAsync();
        var model = await api.ModelAsync(make, "sensor", "none");
        var item = TestApi.Id(await api.Post("/api/items", new { name = itemName, itemClass = "sensor", modelId = model, locationId = room, sensorPosition = "room" }));
        var device = TestApi.Id(await api.Post("/api/devices", new { itemId = item, protocol = "snmp", host = "127.0.0.1", port = sim.Snmp.Port, snmpVersion = "v2c" }));
        var point = TestApi.Id(await api.Post("/api/points", new { deviceConnectionId = device, name = "Temperature", role = "temperature", address = "1.3.6.1.4.1.55555.1.1.1", dataType = "int32", scale = 0.1, unit = "°C" }));
        return (device, point, item);
    }

    [Fact]
    public async Task One_hour_trend_has_60_one_minute_buckets_and_export_returns_the_raw_rows()
    {
        var (_, point, _) = await PointAsync("=SUM-" + TestApi.U("TH"));
        await Writer.EnsureTableAsync(Ct);

        // An hour in the past that no earlier run wrote for this point id.
        DateTime end;
        do end = DateTime.UtcNow.Date.AddDays(-3 - Random.Shared.Next(0, 30)).AddMinutes(10 * Random.Shared.Next(6, 144));   // on a 10-minute boundary
        while (await CountAsync($"point_id = {point} AND ts >= '{end.AddHours(-1):yyyy-MM-ddTHH:mm:ss}Z' AND ts < '{end:yyyy-MM-ddTHH:mm:ss}Z'") > 0);
        var start = end.AddHours(-1);

        // every 30 s, value = minute number, so each 1-minute bucket averages to its own index
        await WriteAsync(point, Enumerable.Range(0, 120).Select(k => (start.AddSeconds(30 * k), (double)(k / 2))));
        await EventuallyAsync(async () => await CountAsync($"point_id = {point} AND ts >= '{start:yyyy-MM-ddTHH:mm:ss}Z' AND ts < '{end:yyyy-MM-ddTHH:mm:ss}Z'") == 120, "120 rows");

        var from = start.ToString("yyyy-MM-ddTHH:mm:ssZ");
        var to = end.ToString("yyyy-MM-ddTHH:mm:ssZ");
        var trend = await api.Get($"/api/telemetry/trend?pointIds={point}&from={from}&to={to}");
        Assert.Equal("1m", trend["bucket"]!.GetValue<string>());
        var values = trend["series"]![0]!["values"]!.AsArray();
        Assert.Equal(60, values.Count);
        Assert.Equal(0, values[0]!["avg"]!.GetValue<double>());
        Assert.Equal(59, values[59]!["max"]!.GetValue<double>());
        Assert.Equal("°C", trend["series"]![0]!["unit"]!.GetValue<string>());

        var tenMinutes = await api.Get($"/api/telemetry/trend?pointIds={point}&from={from}&to={to}&bucket=10m");
        Assert.Equal(6, tenMinutes["series"]![0]!["values"]!.AsArray().Count);

        var csv = await api.Http.GetAsync($"/api/telemetry/export?pointIds={point}&from={from}&to={to}", Ct);
        Assert.Equal("text/csv", csv.Content.Headers.ContentType!.MediaType);
        var lines = (await csv.Content.ReadAsStringAsync(Ct)).TrimEnd().Split('\n');
        Assert.Equal(121, lines.Length);
        Assert.StartsWith("Timestamp (UTC),Item,Point,Role,Value,Unit", lines[0].TrimStart('\uFEFF'));
        Assert.Contains(",'=SUM-", lines[1]);                    // formula guard on the item name
        Assert.EndsWith(",0,°C", lines[1].TrimEnd('\r'));
    }

    [Fact]
    public async Task Load_over_time_adds_up_the_mean_of_each_point()
    {
        await Writer.EnsureTableAsync(Ct);
        var reader = factory.Services.GetRequiredService<QuestDbReader>();
        // ids no device has: the table keeps the values of earlier runs, and those reuse the ids of real points
        long a = Random.Shared.Next(1_000_000_000, 2_000_000_000), b = a + 1;
        var at = DateTime.UtcNow.Date.AddDays(-1).AddHours(6);
        // a is read twice as often as b: the sum must weigh them the same
        await WriteAsync(a, [(at, 2), (at.AddMinutes(1), 2), (at.AddMinutes(2), 4), (at.AddMinutes(3), 4), (at.AddMinutes(10), 5)]);
        await WriteAsync(b, [(at, 1), (at.AddMinutes(2), 1)]);

        List<SumBucket> sums = [];
        await EventuallyAsync(async () => (sums = await reader.SumTrendAsync([a, b], at, at.AddHours(1), "5m", Ct)).Sum(v => v.Sum) == 9, "the summed load");
        Assert.Equal([new SumBucket(at, 4), new SumBucket(at.AddMinutes(10), 5)], sums);       // 3 + 1, then a alone
        Assert.Empty(await reader.SumTrendAsync([], at, at.AddHours(1), "5m", Ct));
    }

    [Fact]
    public async Task Trend_and_latest_validate_their_input()
    {
        var (_, point, _) = await PointAsync(TestApi.U("TH"));
        await api.Problem(await api.Http.GetAsync("/api/telemetry/trend", Ct), HttpStatusCode.BadRequest);
        await api.Problem(await api.Http.GetAsync($"/api/telemetry/trend?pointIds={point}&bucket=7m", Ct), HttpStatusCode.BadRequest);
        await api.Problem(await api.Http.GetAsync($"/api/telemetry/trend?pointIds={point}&from=2020-01-01T00:00:00Z&bucket=1m", Ct), HttpStatusCode.BadRequest);
        await api.Problem(await api.Http.GetAsync($"/api/telemetry/trend?pointIds={point}&from=2026-01-02T00:00:00Z&to=2026-01-01T00:00:00Z", Ct), HttpStatusCode.BadRequest);
        await api.Problem(await api.Http.GetAsync("/api/telemetry/trend?pointIds=99999999", Ct), HttpStatusCode.NotFound);
        await api.Problem(await api.Http.GetAsync("/api/telemetry/trend?pointIds=abc", Ct), HttpStatusCode.BadRequest);
        await api.Problem(await api.Http.GetAsync("/api/telemetry/latest", Ct), HttpStatusCode.BadRequest);
        await api.Problem(await api.Http.GetAsync("/api/telemetry/latest?locationId=99999999", Ct), HttpStatusCode.NotFound);
        var ids = string.Join(',', Enumerable.Range(1, 21));
        await api.Problem(await api.Http.GetAsync($"/api/telemetry/trend?pointIds={ids}", Ct), HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task Latest_gives_rack_kW_max_inlet_and_room_environment()
    {
        var (_, room) = await api.RoomAsync();
        var make = await api.MakeAsync();
        var cab = await api.CabinetAsync(room, await api.CabinetModelAsync(make), powerLimitKw: 8);
        var pduModel = await api.ModelAsync(make, "rack_pdu", "zero_u");
        var sensorModel = await api.ModelAsync(make, "sensor", "none");
        var pduA = await api.MountAsync(pduModel, cab, null, cls: "rack_pdu");
        var pduB = await api.MountAsync(pduModel, cab, null, cls: "rack_pdu");
        var front = TestApi.Id(await api.Post("/api/items", new { name = TestApi.U("TH"), itemClass = "sensor", modelId = sensorModel, cabinetId = cab, sensorPosition = "front_mid" }));
        var rear = TestApi.Id(await api.Post("/api/items", new { name = TestApi.U("TH"), itemClass = "sensor", modelId = sensorModel, cabinetId = cab, sensorPosition = "rear_mid" }));
        var roomSensor = TestApi.Id(await api.Post("/api/items", new { name = TestApi.U("TH"), itemClass = "sensor", modelId = sensorModel, locationId = room, sensorPosition = "room" }));

        var polling = factory.Services.GetRequiredService<PollingService>();
        async Task Wire(long item, params (string Role, string Oid, string Type, double Scale)[] points)
        {
            var dev = TestApi.Id(await api.Post("/api/devices", new { itemId = item, protocol = "snmp", host = "127.0.0.1", port = sim.Snmp.Port, snmpVersion = "v2c" }));
            foreach (var p in points)
                await api.Post("/api/points", new { deviceConnectionId = dev, name = p.Role, role = p.Role, address = p.Oid, dataType = p.Type, scale = p.Scale });
            Assert.True((await polling.PollDeviceAsync(dev, Ct))!.Reached);
        }
        await Wire(pduA, ("pdu_kw", "1.3.6.1.4.1.55555.2.7.1", "gauge", 0.01), ("pdu_inlet_a", "1.3.6.1.4.1.55555.2.7.2", "gauge", 0.01));
        await Wire(pduB, ("pdu_kw", "1.3.6.1.4.1.55555.2.8.1", "gauge", 0.01), ("pdu_inlet_a", "1.3.6.1.4.1.55555.2.8.2", "gauge", 0.01));
        await Wire(front, ("temperature", "1.3.6.1.4.1.55555.1.4.1", "int32", 0.1));        // A04: hot spot
        await Wire(rear, ("temperature", "1.3.6.1.4.1.55555.1.4004.1", "int32", 0.1));      // rear: hot exhaust air, neither an inlet nor the room
        await Wire(roomSensor, ("temperature", "1.3.6.1.4.1.55555.1.21.1", "int32", 0.1), ("humidity", "1.3.6.1.4.1.55555.1.21.2", "int32", 0.1));

        var latest = await api.Get($"/api/telemetry/latest?locationId={room}");
        Assert.Equal(8, latest["points"]!.AsArray().Count);
        var rack = latest["racks"]!.AsArray().Single()!;
        var kw = rack["measuredKw"]!.GetValue<double>();
        Assert.InRange(kw, 0.2, 10);
        Assert.InRange(rack["maxInletC"]!.GetValue<double>(), 27, 31);
        Assert.Equal(Math.Round(kw / 8 * 100, 1), rack["measuredPct"]!.GetValue<double>());
        var env = latest["rooms"]!.AsArray().Single()!;
        Assert.Equal(3, env["sensorCount"]!.GetValue<int>());
        Assert.InRange(env["maxTempC"]!.GetValue<double>(), 27, 31);
        Assert.InRange(env["avgHumidityPct"]!.GetValue<double>(), 35, 60);

        var summary = await api.Get($"/api/racks/{cab}/summary");
        Assert.Equal(kw, summary["measuredKw"]!.GetValue<double>());
        Assert.NotNull(summary["measuredAmps"]);
        Assert.Equal(Math.Round(kw * 1000 * 3.412), summary["measuredBtu"]!.GetValue<double>());

        var byItem = await api.Get($"/api/telemetry/latest?itemIds={pduA},{pduB}");
        Assert.Equal(4, byItem["points"]!.AsArray().Count);
        Assert.Empty(byItem["racks"]!.AsArray());
    }

    [Fact]
    public async Task Retention_drops_day_partitions_older_than_the_setting()
    {
        var (_, point, _) = await PointAsync(TestApi.U("TH"));
        await Writer.EnsureTableAsync(Ct);
        var reader = factory.Services.GetRequiredService<QuestDbReader>();
        var old = DateTime.UtcNow.Date.AddDays(-400).AddHours(12);
        var oldDay = old.ToString("yyyy-MM-dd");
        await WriteAsync(point, [(old, 1), (DateTime.UtcNow.AddMinutes(-5), 2)]);
        await EventuallyAsync(async () => (await reader.PartitionsAsync(Ct)).Contains(oldDay), $"partition {oldDay}");

        string? kept;
        var (scope, db) = factory.NewDb();
        using (scope)
        {
            var setting = await db.Settings.SingleAsync(s => s.Key == RetentionService.SettingKey, Ct);
            kept = setting.Value;
            setting.Value = "200";
            await db.SaveChangesAsync(Ct);
        }
        var dropped = await factory.Services.GetRequiredService<RetentionService>().RunOnceAsync(Ct);
        Assert.Contains(oldDay, dropped);
        await EventuallyAsync(async () => !(await reader.PartitionsAsync(Ct)).Contains(oldDay), $"partition {oldDay} to go");
        Assert.Contains(DateTime.UtcNow.ToString("yyyy-MM-dd"), await reader.PartitionsAsync(Ct));
        Assert.Empty(await factory.Services.GetRequiredService<RetentionService>().RunOnceAsync(Ct));

        // the settings test expects the default, whichever of the two runs first
        var (after, db2) = factory.NewDb();
        using (after) await db2.Settings.Where(s => s.Key == RetentionService.SettingKey).ExecuteUpdateAsync(u => u.SetProperty(s => s.Value, kept), Ct);
    }
}
