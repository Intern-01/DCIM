using System.Text.Json.Nodes;
using System.Net;
using System.Net.Http.Json;
using Dcim.Api.Database;
using Dcim.Api.Modules.Alarms;
using Dcim.Api.Modules.FloorPlans;
using Dcim.Api.Modules.Telemetry;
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
            // six racks are measured at the foot, middle and top of the front door; the rest in the middle only
            var threeHigh = r["name"]!.GetValue<string>() is "A02" or "A06" or "A09" or "B03" or "B06" or "B10";
            Assert.Equal(threeHigh ? 3 : 1, r["rack"]!["sensorCount"]!.GetValue<int>());
            Assert.Equal("unknown", r["commStatus"]!.GetValue<string>());    // devices not polled yet
        });
        Assert.True(racks.Single(r => r!["name"]!.GetValue<string>() == "A04")!["rack"]!["budgetPct"]!.GetValue<double>() > 75);   // hot spot
        Assert.Equal(2, objects.Count(o => o!["itemClass"]!.GetValue<string>() == "crac"));
        Assert.Equal(36, objects.Count(o => o!["itemClass"]!.GetValue<string>() == "sensor"));
        var a06 = objects.Where(o => o!["sensor"]?["cabinetName"]?.GetValue<string>() == "A06").Select(o => o!["sensor"]!["heightM"]!.GetValue<double>()).Order().ToList();
        Assert.Equal(3, a06.Count);
        Assert.True(a06[0] < 0.5 && a06[2] > 1.5, $"A06 sensors at {string.Join(", ", a06)} m");
        Assert.All(objects.Where(o => o!["itemClass"]!.GetValue<string>() == "crac"), c =>
        {
            Assert.Equal(7, c!["values"]!.AsArray().Count);
            Assert.Equal(50, c["rating"]!["kw"]!.GetValue<double>());
        });

        var ups = await api.Get($"/api/floorplans/{await SeedAsync("UPS Room")}/scene");
        var ups1 = ups["objects"]!.AsArray().Single(o => o!["name"]!.GetValue<string>() == "UPS-1")!;
        Assert.Equal(["ups_mode", "ups_alarm", "ups_input_v", "ups_output_v", "ups_battery_pct", "ups_battery_temp", "ups_load_pct", "ups_output_kw", "ups_runtime_min"],
            ups1["values"]!.AsArray().Select(v => v!["role"]!.GetValue<string>()));
        Assert.Equal(200, ups1["rating"]!["kw"]!.GetValue<double>());
        Assert.Equal("UPS A", ups1["rating"]!["redundancyGroup"]!.GetValue<string>());

        var gen = (await api.Get($"/api/floorplans/{await SeedAsync("Generator Yard")}/scene"))["objects"]!.AsArray().Single(o => o!["name"]!.GetValue<string>() == "GEN-1")!;
        Assert.Contains("gen_ats_position", gen["values"]!.AsArray().Select(v => v!["role"]!.GetValue<string>()));
        Assert.Equal(1000, gen["rating"]!["fuelTankL"]!.GetValue<double>());
        Assert.Null(gen["rating"]!["fuelUseLPerKwh"]);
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
    public async Task Demo_floor_moves_everything_to_one_floor_of_200_racks_and_follows_the_rules()
    {
        var hall = await SeedAsync();
        var (scope, db) = factory.NewDb();
        using var _ = scope;
        // inside a transaction that is never committed: the other tests keep the plain seed
        await using var tx = await db.Database.BeginTransactionAsync(TestApi.Ct);
        await using (var cmd = db.Database.GetDbConnection().CreateCommand())
        {
            cmd.Transaction = Microsoft.EntityFrameworkCore.Storage.DbContextTransactionExtensions.GetDbTransaction(tx);
            cmd.CommandText = await File.ReadAllTextAsync(Path.Combine(AppContext.BaseDirectory, "Database", "DcimDemoFloor_pg.sql"), TestApi.Ct);
            await cmd.ExecuteNonQueryAsync(TestApi.Ct);
        }

        Assert.Equal("Data Centre Floor", (await db.Locations.AsNoTracking().SingleAsync(l => l.Id == hall, TestApi.Ct)).Name);
        Assert.False(await db.Locations.AnyAsync(l => l.Name == "UPS Room" || l.Name == "Generator Yard" || l.Name == "Data Hall 1", TestApi.Ct));

        var rules = scope.ServiceProvider.GetRequiredService<FloorPlanRules>();
        var placed = await rules.PlacedAsync(hall, null, TestApi.Ct);
        Assert.Equal(["cabinet 200", "crac 12", "floor_pdu 10", "generator 2", "sensor 6", "ups 4"],
            placed.GroupBy(p => p.Obj.ItemClass).Select(g => $"{g.Key} {g.Count()}").Order());
        Assert.All(placed, p => Assert.True(p.Box.Inside(55, 44), $"{p.Obj.Name} is outside the room"));
        var solid = placed.Where(p => FloorPlanGeometry.TakesTiles(p.Obj.ItemClass)).ToList();
        for (var a = 0; a < solid.Count; a++)
            for (var b = a + 1; b < solid.Count; b++)
                Assert.False(solid[a].Box.Overlaps(solid[b].Box), $"{solid[a].Obj.Name} overlaps {solid[b].Obj.Name}");

        var mounted = await (from i in db.Items.AsNoTracking()
                             join m in db.Models on i.ModelId equals m.Id
                             where i.LocationId == hall && i.CabinetId != null && i.UPosition != null
                             select new { Rack = i.CabinetId!.Value, i.Name, U = i.UPosition!.Value, Top = i.UPosition!.Value + (m.RuHeight ?? 1) - 1 }).ToListAsync(TestApi.Ct);
        foreach (var rack in mounted.GroupBy(m => m.Rack))
        {
            var top = 0;
            foreach (var i in rack.OrderBy(i => i.U))
            {
                Assert.True(i.U > top && i.Top <= 42, $"{i.Name} at U{i.U} does not fit");
                top = i.Top;
            }
        }

        // every live load has two feeds, each from its own PDU, and every link names its ports
        var links = await db.PowerLinks.AsNoTracking().ToListAsync(TestApi.Ct);
        Assert.All(links, l => Assert.True(l.SourcePortId is not null && l.LoadPortId is not null));
        var racksWithPower = await db.Items.Where(i => i.LocationId == hall && i.ItemClass == "rack_pdu").GroupBy(i => i.CabinetId).CountAsync(g => g.Count() == 2, TestApi.Ct);
        Assert.Equal(198, racksWithPower);                           // C01 and C02 of the seed stay planned
        var areas = (await db.FloorAreas.AsNoTracking().OrderBy(a => a.Id).ToListAsync(TestApi.Ct)).ConvertAll(FloorAreaService.ToDto);
        Assert.Equal(["Data hall 2 0", "Corridor 0 0", "UPS room 1 13", "Generator yard 1 2", "Entrance 2 0", "Network room 1 6", "Operations room 1 5", "Staging and store 2 8", "Loading bay 1 6"],
            areas.Select(a => $"{a.Name} {a.Doors.Count} {a.Fittings.Count}"));
        // each area can be saved again as it is, and together they fill the floor without a gap or an overlap
        Assert.All(areas, a => Assert.True(new AreaWriteValidator().Validate(new AreaWriteDto
        {
            Name = a.Name, LeftM = a.LeftM, TopM = a.TopM, LengthM = a.LengthM, WidthM = a.WidthM, Boundary = a.Boundary, RotationDeg = a.RotationDeg, Doors = a.Doors, Fittings = a.Fittings,
        }).IsValid, a.Name));
        Assert.Equal(33 * 26.4, areas.Sum(a => a.LengthM * a.WidthM), 6);
        Assert.All(areas, a => Assert.DoesNotContain(areas, b => a.Id < b.Id && a.LeftM < b.LeftM + b.LengthM - 0.001 && b.LeftM < a.LeftM + a.LengthM - 0.001
                                                                  && a.TopM < b.TopM + b.WidthM - 0.001 && b.TopM < a.TopM + a.WidthM - 0.001));
        // 200 floor vents, none of them under equipment
        var vents = FloorPlanGeometry.Tiles(await db.FloorPlans.Where(p => p.RoomId == hall).Select(p => p.VentTiles).SingleAsync(TestApi.Ct));
        Assert.Equal(200, vents.Distinct().Count());
        Assert.DoesNotContain(vents, v => solid.Any(p => p.Box.Overlaps(new TileRect(v.Col, v.Row, 1, 1))));
        Assert.False(await db.Points.Where(p => p.Role == "temperature").AnyAsync(p => !db.AlarmRules.Any(r => r.PointId == p.Id), TestApi.Ct));

        // room sensors stand on free tiles; machines are read from inside: each UPS has its battery temperature with a limit
        var pins = placed.Where(p => p.Obj.ItemClass == "sensor").ToList();
        Assert.Equal(["HALL-TH-1", "HALL-TH-2", "HALL-TH-3", "HALL-TH-4", "NET-RM-TH", "UPS-RM-TH"], pins.Select(p => p.Obj.Name).Order());
        Assert.All(pins, p => Assert.DoesNotContain(solid, s => s.Box.Overlaps(new TileRect(p.Box.Col + 0.5, p.Box.Row + 0.5, 0.01, 0.01))));
        var battery = await db.Points.Where(p => p.Role == "ups_battery_temp").Select(p => p.Id).ToListAsync(TestApi.Ct);
        Assert.Equal(4, battery.Count);
        Assert.Equal([30.0, 30, 30, 30], await db.AlarmRules.Where(r => battery.Contains(r.PointId)).Select(r => r.Threshold).ToListAsync(TestApi.Ct));

        // every server is read from its own rack: inlet, CPU, power and alarm
        var servers = await (from i in db.Items join p in db.Points on i.Id equals p.ItemId where i.LocationId == hall && i.ItemClass == "server" && p.Role == "server_power_w"
                             select new { i.Name, p.Address }).ToListAsync(TestApi.Ct);
        Assert.Equal(await db.Items.CountAsync(i => i.LocationId == hall && i.ItemClass == "server" && i.Status == "installed", TestApi.Ct), servers.Count);
        Assert.Equal(servers.Count, servers.Select(s => s.Address).Distinct().Count());
        foreach (var (server, n) in new[] { ("SRV-A04-02", 402), ("SRV-A11-01", 2101), ("SRV-C06-01", 4601) })
            Assert.EndsWith($".4.{n}.3", servers.Single(s => s.Name == server).Address);

        // a sensor put in the fenced generator yard counts as outdoors, one in the hall does not
        Assert.Empty(await SensorPlaces.OutdoorIds(db).Join(db.Items.Where(i => i.ItemClass == "sensor"), id => id, i => i.Id, (id, _) => id).ToListAsync(TestApi.Ct));
        var moved = pins.Single(p => p.Obj.Name == "NET-RM-TH").Obj.Id;
        await db.Items.Where(i => i.Id == moved).ExecuteUpdateAsync(u => u.SetProperty(i => i.GridCol, 48).SetProperty(i => i.GridRow, 12), TestApi.Ct);
        Assert.Contains(moved, await SensorPlaces.OutdoorIds(db).ToListAsync(TestApi.Ct));

        // five rear sensors to a hot aisle, each read from its own rack, with the limits of a rack's back
        var rear = await (from i in db.Items join c in db.Items on i.CabinetId equals c.Id join p in db.Points on i.Id equals p.ItemId
                          where i.LocationId == hall && i.SensorPosition == "rear_top" && p.Role == "temperature"
                          select new { Rack = c.Name, p.Id, p.Address }).ToListAsync(TestApi.Ct);
        Assert.Equal(["A 5", "B 3", "C 2", "D 3", "E 2", "F 3", "G 2", "H 3", "J 2", "K 5"], rear.GroupBy(x => x.Rack[..1]).Select(g => $"{g.Key} {g.Count()}").Order());
        foreach (var (rack, n) in new[] { ("A02", 2), ("A14", 24), ("B10", 20), ("B18", 38), ("C06", 46), ("K17", 197) })
            Assert.EndsWith($".1.{4000 + n}.1", rear.Single(x => x.Rack == rack).Address);
        var ids = rear.Select(x => x.Id).ToList();
        Assert.Equal([40.0, 45.0], await db.AlarmRules.Where(r => ids.Contains(r.PointId)).Select(r => r.Threshold).Distinct().Order().ToListAsync(TestApi.Ct));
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

        var chain = (await api.Get($"/api/power/chain?locationId={hall}")).AsArray();
        Assert.Equal(["0 GEN-1", "1 UPS-1", "2 FPDU-1", "1 UPS-2", "2 FPDU-2"], chain.Select(n => $"{n!["depth"]} {n["name"]!.GetValue<string>()}"));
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
        Assert.All(inv["byRoom"]!.AsArray(), c => Assert.True(c!["id"]!.GetValue<long>() > 0));       // a room opens the assets of its location
        var models = inv["byModel"]!.AsArray().Select(c => c!["count"]!.GetValue<int>()).ToList();
        Assert.InRange(models.Count, 2, 12);
        Assert.Equal(models.OrderByDescending(n => n), models);
        Assert.True(models.Sum() <= inv["byMake"]!.AsArray().Sum(c => c!["count"]!.GetValue<int>()));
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

        var load = await api.Get($"/api/dashboard/power-trend?locationId={site}&hours=24");
        Assert.Equal("10m", load["bucket"]!.GetValue<string>());
        await api.Problem(await api.Http.GetAsync("/api/dashboard/power-trend?hours=800", TestApi.Ct), HttpStatusCode.BadRequest);

        var env = await api.Get($"/api/dashboard/environment?locationId={site}&hours=6");
        var rooms = env["rooms"]!.AsArray().Select(r => r!["name"]!.GetValue<string>()).ToList();
        Assert.Contains("Data Hall 1", rooms);
        Assert.InRange(env["temperaturePoints"]!.AsArray().Count, 1, 20);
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
