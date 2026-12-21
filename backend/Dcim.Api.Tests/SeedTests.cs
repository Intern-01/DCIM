using System.Text.Json.Nodes;
using System.Net;
using System.Net.Http.Json;
using Dcim.Api.Database;
using Dcim.Api.Modules.FloorPlans;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;

namespace Dcim.Api.Tests;

/// <summary>Loads DcimSeed_pg.sql into the test database once and checks it against the API's own rules.</summary>
[Collection(ApiCollection.Name)]
public class SeedTests(DcimApiFactory factory)
{
    private readonly TestApi api = new(factory.CreateClient());
    private static readonly SemaphoreSlim Gate = new(1, 1);
    private static bool _loaded;

    private async Task<long> SeedAsync(string room = "Data Hall 1")
    {
        await Gate.WaitAsync(TestApi.Ct);
        try
        {
            if (!_loaded)
            {
                var sql = await File.ReadAllTextAsync(Path.Combine(AppContext.BaseDirectory, "Database", "DcimSeed_pg.sql"), TestApi.Ct);
                await using var conn = new NpgsqlConnection(DcimApiFactory.TestConnectionString);
                await conn.OpenAsync(TestApi.Ct);
                await using var cmd = new NpgsqlCommand(sql, conn);
                await cmd.ExecuteNonQueryAsync(TestApi.Ct);
                _loaded = true;
            }
        }
        finally { Gate.Release(); }
        var (scope, db) = factory.NewDb();
        using var _ = scope;
        return await db.Locations.Where(l => l.Name == room).Select(l => l.Id).SingleAsync(TestApi.Ct);
    }

    [Fact]
    public async Task Seeded_data_hall_scene_returns_every_rack_with_values()
    {
        var hall = await SeedAsync();
        var scene = await api.Get($"/api/floorplans/{hall}/scene");
        Assert.Equal(20, scene["grid"]!["cols"]!.GetValue<int>());
        Assert.Equal(2, scene["unplacedCount"]!.GetValue<int>());
        var objects = scene["objects"]!.AsArray();
        var racks = objects.Where(o => o!["itemClass"]!.GetValue<string>() == "cabinet").ToList();
        Assert.Equal(20, racks.Count);
        Assert.All(racks, r =>
        {
            Assert.InRange(r!["rack"]!["usedU"]!.GetValue<int>(), 7, 30);
            Assert.True(r["rack"]!["budgetedKw"]!.GetValue<double>() > 0);
            Assert.Equal(1, r["rack"]!["sensorCount"]!.GetValue<int>());
            Assert.Equal("unknown", r["commStatus"]!.GetValue<string>());    // devices not polled yet
        });
        Assert.True(racks.Single(r => r!["name"]!.GetValue<string>() == "A04")!["rack"]!["budgetPct"]!.GetValue<double>() > 75);   // hot spot
        Assert.Equal(2, objects.Count(o => o!["itemClass"]!.GetValue<string>() == "crac"));
        Assert.Equal(24, objects.Count(o => o!["itemClass"]!.GetValue<string>() == "sensor"));
        Assert.All(objects.Where(o => o!["itemClass"]!.GetValue<string>() == "crac"), c => Assert.Equal(5, c!["values"]!.AsArray().Count));

        var ups = await api.Get($"/api/floorplans/{await SeedAsync("UPS Room")}/scene");
        Assert.Equal(6, ups["objects"]!.AsArray().Single(o => o!["name"]!.GetValue<string>() == "UPS-1")!["values"]!.AsArray().Count);
    }

    [Fact]
    public async Task Seeded_placements_and_rack_contents_follow_the_rules()
    {
        await SeedAsync();
        var (scope, db) = factory.NewDb();
        using var _ = scope;
        var rules = scope.ServiceProvider.GetRequiredService<FloorPlanRules>();
        foreach (var roomId in await db.FloorPlans.Select(p => p.RoomId).ToListAsync(TestApi.Ct))
        {
            var plan = await rules.PlanAsync(roomId, TestApi.Ct);
            var placed = await rules.PlacedAsync(roomId, null, TestApi.Ct);
            var cols = FloorPlanGeometry.GridCount(plan.LengthM, plan.TileSizeM);
            var rows = FloorPlanGeometry.GridCount(plan.WidthM, plan.TileSizeM);
            Assert.All(placed, p => Assert.True(p.Box.Inside(cols, rows), $"{p.Obj.Name} is outside the room"));
            var solid = placed.Where(p => FloorPlanGeometry.TakesTiles(p.Obj.ItemClass)).ToList();
            for (var a = 0; a < solid.Count; a++)
                for (var b = a + 1; b < solid.Count; b++)
                    Assert.False(solid[a].Box.Overlaps(solid[b].Box), $"{solid[a].Obj.Name} overlaps {solid[b].Obj.Name}");
        }

        // every rack-mounted item would pass the API's own placement check
        var racks = scope.ServiceProvider.GetRequiredService<Dcim.Api.Modules.Racks.RackRules>();
        var mounted = await db.Items.AsNoTracking().Where(i => i.CabinetId != null).ToListAsync(TestApi.Ct);
        var models = await db.Models.AsNoTracking().ToDictionaryAsync(m => m.Id, TestApi.Ct);
        foreach (var i in mounted)
            await racks.CheckAsync(i.Id, models[i.ModelId!.Value], i.CabinetId!.Value, i.UPosition, i.Face, i.Rails, i.ZeroUSide, TestApi.Ct);
    }

    [Fact]
    public async Task Placing_on_a_seeded_rack_returns_409()
    {
        var hall = await SeedAsync();
        var unplaced = (await api.Get($"/api/floorplans/{hall}/unplaced")).AsArray();
        Assert.Equal(["C01", "C02"], unplaced.Select(u => u!["name"]!.GetValue<string>()));
        var p = await api.Problem(await api.PostRaw($"/api/floorplans/{hall}/placements", new { itemId = TestApi.Id(unplaced[0]!), gridCol = 5, gridRow = 3 }), HttpStatusCode.Conflict);
        Assert.Contains("overlaps A01", p["detail"]!.GetValue<string>());
    }

    [Fact]
    public async Task Seeded_rack_elevation_counts_used_and_free_U()
    {
        var hall = await SeedAsync();
        var (scope, db) = factory.NewDb();
        using var _ = scope;
        var a01 = await db.Items.Where(i => i.Name == "A01" && i.LocationId == hall).Select(i => i.Id).SingleAsync(TestApi.Ct);
        var s = (await api.Get($"/api/racks/{a01}/elevation"))["summary"]!;
        // A01 (r = 1): 3 servers from U10: DL380 (2U) U10–11, R750 (2U) U12–13, R650 (1U) U14; blanking U9 and U15; switch U42, patch U41, cable mgr U40
        Assert.Equal(10, s["usedU"]!.GetValue<int>());
        Assert.Equal(32, s["freeU"]!.GetValue<int>());
        Assert.Equal(24, s["largestFreeBlockU"]!.GetValue<int>());   // U16–U39
        Assert.Equal(2, (await api.Get($"/api/racks/{a01}/elevation"))["zeroU"]!.AsArray().Count);
    }

    [Fact]
    public async Task Seeded_server_traces_up_to_the_generator()
    {
        var hall = await SeedAsync();
        var (scope, db) = factory.NewDb();
        using var _ = scope;
        var srv = await db.Items.Where(i => i.Name == "SRV-A01-01" && i.LocationId == hall).Select(i => i.Id).SingleAsync(TestApi.Ct);
        var paths = (await api.Get($"/api/power/trace/{srv}"))["paths"]!.AsArray();
        string Names(JsonNode p) => string.Join(" → ", p["hops"]!.AsArray().Select(h => h!["name"]!.GetValue<string>()));
        Assert.Equal("SRV-A01-01 → A01-PDU-A → FPDU-1 → UPS-1 → GEN-1", Names(paths[0]!));
        Assert.Equal("SRV-A01-01 → A01-PDU-B → FPDU-2 → UPS-2 → GEN-1", Names(paths[1]!));
    }

    [Fact]
    public async Task Seeded_miswired_rack_is_the_only_power_warning()
    {
        var hall = await SeedAsync();
        var warnings = (await api.Get($"/api/power/warnings?locationId={hall}")).AsArray();
        var w = Assert.Single(warnings)!;
        Assert.Equal("same_ups", w["kind"]!.GetValue<string>());
        Assert.Equal("B05", w["itemName"]!.GetValue<string>());
        Assert.Contains("UPS-1", w["message"]!.GetValue<string>());

        var tree = await api.Get($"/api/power/tree?locationId={hall}");
        var gen = Assert.Single(tree["roots"]!.AsArray())!;
        Assert.Equal("GEN-1", gen["name"]!.GetValue<string>());
        Assert.Equal(["UPS-1", "UPS-2"], gen["children"]!.AsArray().Select(u => u!["name"]!.GetValue<string>()));
    }
    [Fact]
    public async Task Seeded_overview_leads_with_ups_and_generator_tiles()
    {
        var site = await SeedAsync("HQ Data Centre");
        var o = await api.Get($"/api/dashboard/overview?locationId={site}");
        Assert.Equal(["UPS-1", "UPS-2"], o["ups"]!.AsArray().Select(u => u!["name"]!.GetValue<string>()));
        var ups = o["ups"]![0]!;
        Assert.Equal("UPS Room", ups["room"]!.GetValue<string>());
        Assert.Equal(200, ups["ratingKw"]!.GetValue<double>());
        Assert.NotNull(ups["loadPct"]!["pointId"]);                                // tiles carry the point for their trend
        Assert.Equal("GEN-1", Assert.Single(o["generators"]!.AsArray())!["name"]!.GetValue<string>());
        Assert.NotNull(o["generators"]![0]!["fuelPct"]);
        Assert.Equal(2, o["cooling"]!.AsArray().Count);

        var hall = await SeedAsync();
        var space = await api.Get($"/api/dashboard/space?locationId={hall}");
        var racks = space["racks"]!.AsArray();
        Assert.Equal(o["racks"]!.GetValue<int>(), racks.Count);                     // every cabinet is in Data Hall 1
        Assert.Equal(racks.Sum(r => r!["usedU"]!.GetValue<int>()), space["usedU"]!.GetValue<int>());
        Assert.Equal(space["usedU"]!.GetValue<int>(), o["usedU"]!.GetValue<int>());
        var room = Assert.Single(space["rooms"]!.AsArray())!;
        Assert.Equal("Data Hall 1", room["name"]!.GetValue<string>());
        Assert.Equal(space["totalU"]!.GetValue<int>(),
            room["usedU"]!.GetValue<int>() + room["reservedU"]!.GetValue<int>() + room["freeU"]!.GetValue<int>());

        var alarms = await api.Get($"/api/dashboard/alarms?locationId={site}");
        Assert.Equal(0, alarms["counts"]!["active"]!.GetValue<int>());
        Assert.Empty(alarms["recent"]!.AsArray());
    }

    [Fact]
    public async Task Seeded_inventory_power_and_environment_dashboards_add_up()
    {
        var site = await SeedAsync("HQ Data Centre");
        var inv = await api.Get($"/api/dashboard/inventory?locationId={site}");
        var total = inv["items"]!.GetValue<int>();
        Assert.Equal(total, inv["byClass"]!.AsArray().Sum(c => c!["count"]!.GetValue<int>()));
        Assert.Equal(total, inv["byStatus"]!.AsArray().Sum(c => c!["count"]!.GetValue<int>()));
        Assert.Equal(total, inv["byRoom"]!.AsArray().Sum(c => c!["count"]!.GetValue<int>()));
        var servers = inv["classStatus"]!.AsArray().Single(c => c!["itemClass"]!.GetValue<string>() == "server")!;
        Assert.Equal(inv["byClass"]!.AsArray().Single(c => c!["key"]!.GetValue<string>() == "server")!["count"]!.GetValue<int>(),
            servers["planned"]!.GetValue<int>() + servers["installed"]!.GetValue<int>() + servers["poweredOff"]!.GetValue<int>()
            + servers["storage"]!.GetValue<int>() + servers["archived"]!.GetValue<int>());
        var devices = inv["devices"]!;
        Assert.Equal(devices["total"]!.GetValue<int>(), inv["devicesByProtocol"]!.AsArray().Sum(c => c!["count"]!.GetValue<int>()));

        var power = await api.Get($"/api/dashboard/power?locationId={site}");
        Assert.Equal(1, power["powerWarnings"]!.GetValue<int>());                 // B05 A and B on UPS-1
        Assert.Equal(["FPDU-1", "FPDU-2"], power["floorPdus"]!.AsArray().Select(f => f!["name"]!.GetValue<string>()));
        Assert.True(power["budgetKw"]!.GetValue<double>() > 0);
        Assert.Equal(power["racks"]!.AsArray().Sum(r => r!["budgetKw"]!.GetValue<double>()), power["budgetKw"]!.GetValue<double>(), 1);

        var env = await api.Get($"/api/dashboard/environment?locationId={site}&hours=6");
        var rooms = env["rooms"]!.AsArray().Select(r => r!["name"]!.GetValue<string>()).ToList();
        Assert.Contains("Data Hall 1", rooms);
        Assert.Equal("1m", env["bucket"]!.GetValue<string>());
        Assert.Equal(rooms, env["trends"]!.AsArray().Select(t => t!["name"]!.GetValue<string>()));
        Assert.Equal(power["racks"]!.AsArray().Count, env["racks"]!.AsArray().Count);

        await api.Problem(await api.Http.GetAsync($"/api/dashboard/environment?hours=0", TestApi.Ct), HttpStatusCode.BadRequest);
        await api.Problem(await api.Http.GetAsync($"/api/dashboard/overview?locationId=999999", TestApi.Ct), HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Seeded_editor_and_viewer_sign_in_with_the_demo_password_and_must_change_it()
    {
        await SeedAsync();
        foreach (var (name, role) in new[] { ("editor", "editor"), ("viewer", "viewer") })
        {
            var r = await factory.AnonymousClient().PostAsJsonAsync("/api/auth/login", new { username = name, password = "ChangeMe!123" }, TestApi.Ct);
            var login = await api.Ok(r);
            Assert.Equal(role, login["user"]!["role"]!.GetValue<string>());
            Assert.True(login["user"]!["mustChangePassword"]!.GetValue<bool>());
        }
    }
}
