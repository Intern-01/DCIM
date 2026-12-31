using System.Net;
using System.Net.Http.Headers;
using System.Text.Json.Nodes;
using Dcim.Api.Database.Entities;
using Dcim.Api.Modules.FloorPlans;
using Microsoft.EntityFrameworkCore;

namespace Dcim.Api.Tests;

public class FloorPlanGeometryTests
{
    [Theory]
    [InlineData(0, "A")] [InlineData(25, "Z")] [InlineData(26, "AA")] [InlineData(51, "AZ")] [InlineData(52, "BA")] [InlineData(701, "ZZ")] [InlineData(702, "AAA")]
    public void Column_letters(int index, string expected) => Assert.Equal(expected, FloorPlanGeometry.ColumnLetters(index));

    [Fact]
    public void Grid_is_ceil_of_length_over_tile_without_float_noise()
    {
        Assert.Equal(20, FloorPlanGeometry.GridCount(12, 0.6));
        Assert.Equal(15, FloorPlanGeometry.GridCount(9, 0.6));
        Assert.Equal(14, FloorPlanGeometry.GridCount(8, 0.6));
        Assert.Equal(1, FloorPlanGeometry.GridCount(0.6, 0.6));
    }

    [Fact]
    public void Footprint_comes_from_the_model_and_swaps_at_90_and_270()
    {
        var rack = new ItemModel { WidthMm = 600, DepthMm = 1200 };
        Assert.Equal((1, 2), FloorPlanGeometry.Footprint(ItemClasses.Cabinet, rack, 0.6, 0));
        Assert.Equal((2, 1), FloorPlanGeometry.Footprint(ItemClasses.Cabinet, rack, 0.6, 90));
        Assert.Equal((1, 2), FloorPlanGeometry.Footprint(ItemClasses.Cabinet, rack, 0.6, 180));
        Assert.Equal((3, 1.5), FloorPlanGeometry.Footprint(ItemClasses.Crac, null, 0.6, 0));     // default 1800 × 900, true to scale
        Assert.Equal((1.3333, 2), FloorPlanGeometry.Footprint(ItemClasses.Cabinet, rack, 0.6, 0, new SizeDto(WidthMm: 800)));   // own width, depth of the model
        Assert.Equal((1, 1), FloorPlanGeometry.Footprint(ItemClasses.Sensor, null, 0.6, 0));
        Assert.Equal(1966.9, FloorPlanGeometry.HeightMm(ItemClasses.Cabinet, null, 42));        // 42 × 44.45 + 100
        Assert.Equal(1991, FloorPlanGeometry.HeightMm(ItemClasses.Cabinet, new ItemModel { HeightMm = 1991 }, 42));
        Assert.Equal(2100, FloorPlanGeometry.HeightMm(ItemClasses.Cabinet, new ItemModel { HeightMm = 1991 }, 42, new SizeDto(HeightMm: 2100)));
    }

    [Fact]
    public void Rectangles_that_touch_do_not_overlap_and_labels_name_every_tile_stood_on()
    {
        var wide = new TileRect(2, 1, 1.3333, 2);
        Assert.False(wide.Overlaps(new TileRect(3.3333, 1, 1, 2)));
        Assert.True(wide.Overlaps(new TileRect(3.3, 1, 1, 2)));
        Assert.True(new TileRect(8.6667, 0, 1.3333, 2).Inside(10, 5));
        Assert.False(new TileRect(8.7, 0, 1.3333, 2).Inside(10, 5));
        Assert.Equal("C2–D3", FloorPlanGeometry.RangeLabel(wide, 10, 5, "top_left"));
        Assert.Equal("E2–E3", FloorPlanGeometry.RangeLabel(new TileRect(4, 1, 1, 2), 10, 5, "top_left"));
    }

    [Fact]
    public void Labels_count_from_the_origin_corner()
    {
        var (c, r) = FloorPlanGeometry.Labels(3, 2, "bottom_right");
        Assert.Equal(["C", "B", "A"], c);
        Assert.Equal(["2", "1"], r);
        Assert.Equal("A1", FloorPlanGeometry.TileLabel(0, 0, 3, 2, "top_left"));
        Assert.Equal("A1", FloorPlanGeometry.TileLabel(2, 1, 3, 2, "bottom_right"));
    }
}

[Collection(ApiCollection.Name)]
public class FloorPlanTests(DcimApiFactory factory)
{
    private readonly TestApi api = new(factory.CreateClient());

    /// <summary>Room with a 6 × 3 m plan at 0.6 m tiles = 10 × 5 grid.</summary>
    private async Task<(long Room, long Make, long RackModel)> RoomWithPlanAsync()
    {
        var (_, room) = await api.RoomAsync();
        await api.Put($"/api/floorplans/{room}", new { lengthM = 6, widthM = 3, tileSizeM = 0.6 });
        var make = await api.MakeAsync();
        var rackModel = TestApi.Id(await api.Post("/api/models", new { makeId = make, name = TestApi.U("Rack"), itemClass = "cabinet", mounting = "free_standing", widthMm = 600, depthMm = 1200 }));
        return (room, make, rackModel);
    }

    private Task<HttpResponseMessage> PlaceRaw(long room, object body) => api.PostRaw($"/api/floorplans/{room}/placements", body);

    /// <summary>A room from before the size was required: written straight to the database, so it has no size and no plan.</summary>
    private async Task<long> SizelessRoomAsync()
    {
        var (scope, db) = factory.NewDb();
        using var _ = scope;
        var room = new Location { Code = TestApi.U("R"), Name = TestApi.U("Old room"), Level = "room", SpaceType = "white", CanContainAssets = true };
        db.Locations.Add(room);
        await db.SaveChangesAsync(TestApi.Ct);
        return room.Id;
    }

    [Fact]
    public async Task Plan_returns_grid_and_labels_and_404_until_set_up()
    {
        var room = await SizelessRoomAsync();
        var p = await api.Problem(await api.Http.GetAsync($"/api/floorplans/{room}", TestApi.Ct), HttpStatusCode.NotFound);
        Assert.Contains("no floor plan", p["detail"]!.GetValue<string>());

        var plan = await api.Put($"/api/floorplans/{room}", new { lengthM = 12, widthM = 9, tileSizeM = 0.6 });
        Assert.Equal(20, plan["cols"]!.GetValue<int>());
        Assert.Equal(15, plan["rows"]!.GetValue<int>());
        Assert.Equal("T", plan["columnLabels"]![19]!.GetValue<string>());
        Assert.Equal("15", plan["rowLabels"]![14]!.GetValue<string>());
        Assert.Equal(108, (await api.Get($"/api/locations/{room}"))["areaM2"]!.GetValue<double>());

        await api.Problem(await api.PutRaw($"/api/floorplans/{room}", new { lengthM = 12, widthM = 9, tileSizeM = 0.05 }), HttpStatusCode.BadRequest);
        var (site, _) = await api.RoomAsync();
        await api.Problem(await api.PutRaw($"/api/floorplans/{site}", new { lengthM = 12, widthM = 9 }), HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task A_room_saved_with_a_size_gets_its_floor_plan_and_the_plan_follows_the_room()
    {
        var (_, bare) = await api.RoomAsync();
        var floor = (await api.Get($"/api/locations/{bare}"))["parentId"]!.GetValue<long>();
        object Room(string name, double? lengthM, double? widthM) =>
            new { code = name[^6..], name, level = "room", parentId = floor, spaceType = "white", canContainAssets = true, lengthM, widthM };

        // made with the room: default 0.6 m tiles, numbering from the top left
        var name = TestApi.U("Hall");
        var room = TestApi.Id(await api.Post("/api/locations", Room(name, 12, 9)));
        var plan = await api.Get($"/api/floorplans/{room}");
        Assert.Equal(20, plan["cols"]!.GetValue<int>());
        Assert.Equal(15, plan["rows"]!.GetValue<int>());
        Assert.Equal(0.6, plan["tileSizeM"]!.GetValue<double>());
        Assert.Equal("top_left", plan["originCorner"]!.GetValue<string>());

        // a room too big for 0.6 m tiles gets bigger ones
        var huge = await api.Get($"/api/floorplans/{TestApi.Id(await api.Post("/api/locations", Room(TestApi.U("Huge"), 500, 9)))}");
        Assert.Equal(1.5, huge["tileSizeM"]!.GetValue<double>());
        Assert.Equal(334, huge["cols"]!.GetValue<int>());

        // an old room with no size gets its plan when it is given one
        var old = await SizelessRoomAsync();
        await api.Put($"/api/locations/{old}", Room(TestApi.U("Old"), 30, 9));
        Assert.Equal(50, (await api.Get($"/api/floorplans/{old}"))["cols"]!.GetValue<int>());

        // the plan follows the room's size, but not past a placed rack
        var make = await api.MakeAsync();
        var cab = await api.CabinetAsync(room, await api.CabinetModelAsync(make));
        await api.Ok(await PlaceRaw(room, new { itemId = cab, gridCol = 18, gridRow = 0 }));
        await api.Put($"/api/locations/{room}", Room(name, 15, 9));
        Assert.Equal(25, (await api.Get($"/api/floorplans/{room}"))["cols"]!.GetValue<int>());
        var p = await api.Problem(await api.PutRaw($"/api/locations/{room}", Room(name, 6, 9)), HttpStatusCode.Conflict);
        Assert.Contains("outside the room", p["detail"]!.GetValue<string>());
        Assert.Equal(15, (await api.Get($"/api/locations/{room}"))["lengthM"]!.GetValue<double>());      // the room kept its size too
        Assert.Equal(25, (await api.Get($"/api/floorplans/{room}"))["cols"]!.GetValue<int>());

        // tiles chosen on the floor plan page are kept when the room is resized
        await api.Put($"/api/floorplans/{room}", new { lengthM = 15, widthM = 9, tileSizeM = 0.5 });
        await api.Put($"/api/locations/{room}", Room(name, 20, 9));
        var kept = await api.Get($"/api/floorplans/{room}");
        Assert.Equal(0.5, kept["tileSizeM"]!.GetValue<double>());
        Assert.Equal(40, kept["cols"]!.GetValue<int>());
    }

    [Fact]
    public async Task Placing_refuses_overlap_and_leaving_the_room()
    {
        var (room, _, rackModel) = await RoomWithPlanAsync();
        var a = await api.CabinetAsync(room, rackModel, name: "R1");
        var b = await api.CabinetAsync(room, rackModel, name: "R2");

        var placed = await api.Ok(await PlaceRaw(room, new { itemId = a, gridCol = 2, gridRow = 1 }));
        Assert.Equal("C2–C3", placed["tiles"]!.GetValue<string>());
        Assert.Equal(2, placed["footprintRows"]!.GetValue<int>());

        var p = await api.Problem(await PlaceRaw(room, new { itemId = b, gridCol = 2, gridRow = 2 }), HttpStatusCode.Conflict);
        Assert.Equal("C3–C4 is taken: it overlaps R1 (C2–C3).", p["detail"]!.GetValue<string>());
        await api.Problem(await PlaceRaw(room, new { itemId = b, gridCol = 9, gridRow = 4 }), HttpStatusCode.Conflict);       // 2 rows deep, grid has 5
        await api.Problem(await PlaceRaw(room, new { itemId = b, gridCol = 1, gridRow = 2, rotationDeg = 90 }), HttpStatusCode.Conflict); // B3–C3 hits C3
        await api.Ok(await PlaceRaw(room, new { itemId = b, gridCol = 3, gridRow = 1 }));                                        // right next to it
        await api.Problem(await PlaceRaw(room, new { itemId = b, gridCol = 6, gridRow = 1 }), HttpStatusCode.Conflict);          // already placed
        await api.Problem(await PlaceRaw(room, new { itemId = a, gridCol = 0, gridRow = 0, rotationDeg = 45 }), HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task Move_rotate_remove_and_the_unplaced_list()
    {
        var (room, _, rackModel) = await RoomWithPlanAsync();
        var a = await api.CabinetAsync(room, rackModel, name: "R1");
        var b = await api.CabinetAsync(room, rackModel, name: "R2");
        Assert.Equal(2, (await api.Get($"/api/floorplans/{room}/unplaced")).AsArray().Count);

        await api.Ok(await PlaceRaw(room, new { itemId = a, gridCol = 0, gridRow = 0 }));
        await api.Ok(await PlaceRaw(room, new { itemId = b, gridCol = 4, gridRow = 0 }));
        Assert.Empty((await api.Get($"/api/floorplans/{room}/unplaced")).AsArray());

        var moved = await api.Ok(await api.Http.PatchAsync($"/api/floorplans/{room}/placements/{a}", Json(new { gridCol = 1, gridRow = 3, rotationDeg = 90 }), TestApi.Ct));
        Assert.Equal("B4–C4", moved["tiles"]!.GetValue<string>());
        await api.Problem(await api.Http.PatchAsync($"/api/floorplans/{room}/placements/{b}", Json(new { gridCol = 2, gridRow = 2 }), TestApi.Ct), HttpStatusCode.Conflict);

        Assert.Equal(HttpStatusCode.NoContent, (await api.Http.DeleteAsync($"/api/floorplans/{room}/placements/{a}", TestApi.Ct)).StatusCode);
        var unplaced = (await api.Get($"/api/floorplans/{room}/unplaced")).AsArray();
        Assert.Equal("R1", unplaced.Single()!["name"]!.GetValue<string>());
        Assert.Equal(1, unplaced[0]!["footprint"]!["cols"]!.GetValue<int>());
        Assert.NotNull(await api.Get($"/api/items/{a}"));                                                  // the asset stays

        var viaItem = await api.Put($"/api/items/{a}/placement", new { gridCol = 0, gridRow = 3, rotationDeg = 0 });
        Assert.Equal("A4–A5", viaItem["tiles"]!.GetValue<string>());
        Assert.Equal(HttpStatusCode.NoContent, (await api.PutRaw($"/api/items/{a}/placement", new { gridCol = (int?)null, gridRow = (int?)null })).StatusCode);
    }

    [Fact]
    public async Task Floor_vents_are_added_and_removed_by_tile_and_logged_once_per_change()
    {
        var (room, _, _) = await RoomWithPlanAsync();
        async Task<string> Patch(object body)
        {
            var vents = await api.Ok(await api.Http.PatchAsync($"/api/floorplans/{room}/vents", Json(body), TestApi.Ct));
            return string.Join(" ", vents.AsArray().Select(v => $"{v!["col"]},{v["row"]}"));
        }
        Assert.Empty((await api.Get($"/api/floorplans/{room}/scene"))["vents"]!.AsArray());

        Assert.Equal("1,2 2,2 9,4", await Patch(new { add = new[] { new { col = 9, row = 4 }, new { col = 2, row = 2 }, new { col = 1, row = 2 } } }));
        Assert.Equal("1,2 2,2 9,4", await Patch(new { add = new[] { new { col = 2, row = 2 } } }));                                  // already one
        Assert.Equal("1,2 3,2 9,4", await Patch(new { add = new[] { new { col = 3, row = 2 } }, remove = new[] { new { col = 2, row = 2 }, new { col = 0, row = 0 } } }));
        Assert.Equal(3, (await api.Get($"/api/floorplans/{room}/scene"))["vents"]!.AsArray().Count);

        await api.Problem(await api.Http.PatchAsync($"/api/floorplans/{room}/vents", Json(new { add = new[] { new { col = 10, row = 0 } } }), TestApi.Ct), HttpStatusCode.BadRequest);
        await api.Problem(await api.Http.PatchAsync($"/api/floorplans/{room}/vents", Json(new { add = new[] { new { col = 0, row = -1 } } }), TestApi.Ct), HttpStatusCode.BadRequest);

        var (scope, db) = factory.NewDb();
        using var _ = scope;
        var planId = await db.FloorPlans.Where(p => p.RoomId == room).Select(p => p.Id).SingleAsync(TestApi.Ct);
        var log = await db.AuditLogs.Where(a => a.EntityType == "floor_plans" && a.EntityId == planId.ToString() && a.Field == "vent_tiles" && a.Action == "update")
            .OrderBy(a => a.Id).Select(a => a.NewValue).ToListAsync(TestApi.Ct);
        Assert.Equal(["1,2,2,2,9,4", "1,2,3,2,9,4"], log);

        // a smaller room drops the vents past its new edge
        await api.Put($"/api/floorplans/{room}", new { lengthM = 4.8, widthM = 3, tileSizeM = 0.6 });
        Assert.Equal("1,2 3,2", await Patch(new { }));
    }

    [Fact]
    public async Task Areas_and_their_doors_are_added_changed_and_removed_on_the_plan()
    {
        var (room, _, _) = await RoomWithPlanAsync();                                                       // 6 × 3 m
        var url = $"/api/floorplans/{room}/areas";
        object Door(string side, double atM, double widthM = 1, string opens = "in") => new { side, atM, widthM, opens };
        object Area(string name, double leftM, double lengthM, string boundary = "wall", params object[] doors) => new { name, leftM, topM = 0, lengthM, widthM = 3, boundary, doors };
        async Task<string> Refused(object body, string field)
        {
            var problem = await api.Problem(await api.Http.PostAsync(url, Json(body), TestApi.Ct), HttpStatusCode.BadRequest);
            return problem["errors"]![field]![0]!.GetValue<string>();
        }

        var hall = await api.Problem(await api.Http.PostAsync(url, Json(Area(" Hall ", 0, 4, "wall", Door("right", 1))), TestApi.Ct), HttpStatusCode.Created);
        Assert.Equal("Hall", hall["name"]!.GetValue<string>());
        var id = hall["id"]!.GetValue<long>();

        // a second door, wider and opening outwards; the same request again changes nothing
        var two = Area("Hall", 0, 4, "wall", Door("right", 1), Door("top", 2, 1.8, "out"));
        for (var i = 0; i < 2; i++) Assert.Equal(2, (await api.Put($"{url}/{id}", two))["doors"]!.AsArray().Count);
        var shown = (await api.Get($"/api/floorplans/{room}/scene"))["areas"]!.AsArray().Single()!;
        Assert.Equal("top 2 1.8 out", $"{shown["doors"]![1]!["side"]} {shown["doors"]![1]!["atM"]} {shown["doors"]![1]!["widthM"]} {shown["doors"]![1]!["opens"]}");
        {
            var (scope, db) = factory.NewDb();
            using var _ = scope;
            Assert.Equal(1, await db.AuditLogs.CountAsync(a => a.EntityType == "floor_areas" && a.EntityId == id.ToString() && a.Action == "update", TestApi.Ct));
        }

        Assert.Contains("6 m long", await Refused(Area("Big", 3, 4), "lengthM"));
        Assert.Equal("Name is required.", await Refused(Area(" ", 4, 2), "name"));
        Assert.Contains("Border", await Refused(Area("X", 4, 2, "hedge"), "boundary"));
        Assert.Contains("past the end", await Refused(Area("X", 4, 2, "wall", Door("left", 0.3)), "doors"));
        Assert.Contains("opens", await Refused(Area("X", 4, 2, "wall", Door("left", 1, 1, "up")), "doors"));
        Assert.Contains("overlap", await Refused(Area("X", 4, 2, "wall", Door("top", 1), Door("top", 1.5)), "doors"));
        Assert.Contains("overlap", await Refused(Area("X", 4, 2, "wall", Door("left", 1.5)), "doors"));       // the wall it shares with the hall has a door there

        // turned: kept as it is sent
        Assert.Equal(0, hall["rotationDeg"]!.GetValue<int>());
        Assert.Equal(270, (await api.Put($"{url}/{id}", new { name = "Hall", leftM = 0, topM = 0, lengthM = 4, widthM = 3, boundary = "wall", rotationDeg = 270, doors = new[] { Door("top", 2) } }))["rotationDeg"]!.GetValue<int>());
        Assert.Contains("Rotation", await Refused(new { name = "X", leftM = 4, topM = 0, lengthM = 2, widthM = 3, boundary = "wall", rotationDeg = 45, doors = Array.Empty<object>() }, "rotationDeg"));

        // what stands in it: kept by a request that leaves it out, taken away by an empty list
        object Furnished(object fittings) => new { name = "Hall", leftM = 0, topM = 0, lengthM = 4, widthM = 3, boundary = "wall", doors = Array.Empty<object>(), fittings };
        var desk = (await api.Put($"{url}/{id}", Furnished(new[] { new { kind = "desk", acrossM = 1.5, downM = 1.25, rotationDeg = 180 } })))["fittings"]!.AsArray().Single()!;
        Assert.Equal("desk 1.5 1.25 180", $"{desk["kind"]} {desk["acrossM"]} {desk["downM"]} {desk["rotationDeg"]}");
        Assert.Single((await api.Put($"{url}/{id}", two))["fittings"]!.AsArray());
        Assert.Empty((await api.Put($"{url}/{id}", Furnished(Array.Empty<object>())))["fittings"]!.AsArray());
        Assert.Contains("known kind", await Refused(Furnished(new[] { new { kind = "piano", acrossM = 1, downM = 1, rotationDeg = 0 } }), "fittings"));
        Assert.Contains("known kind", await Refused(Furnished(new[] { new { kind = "desk", acrossM = 1, downM = 1, rotationDeg = 45 } }), "fittings"));

        // a smaller room may not cut an area off
        await api.Problem(await api.PutRaw($"/api/floorplans/{room}", new { lengthM = 3, widthM = 3, tileSizeM = 0.6 }), HttpStatusCode.Conflict);

        await api.Problem(await api.PutRaw($"/api/floorplans/{room}/areas/{id + 999}", two), HttpStatusCode.NotFound);
        Assert.Equal(HttpStatusCode.NoContent, (await api.Http.DeleteAsync($"{url}/{id}", TestApi.Ct)).StatusCode);
        Assert.Empty((await api.Get($"/api/floorplans/{room}/scene"))["areas"]!.AsArray());
    }

    [Fact]
    public async Task Creating_a_new_rack_from_the_palette_creates_the_asset_and_row()
    {
        var (room, _, rackModel) = await RoomWithPlanAsync();
        var r = await api.Problem(await PlaceRaw(room, new { newItem = new { name = "X", modelId = rackModel }, itemId = 5, gridCol = 0, gridRow = 0 }), HttpStatusCode.BadRequest);
        Assert.NotNull(r["errors"]!["itemId"]);

        var created = await api.Problem(await PlaceRaw(room, new { newItem = new { name = "N1", modelId = rackModel, rowName = "Row Z", powerLimitKw = 7, customer = "Finance" }, gridCol = 7, gridRow = 2 }), HttpStatusCode.Created);
        var item = await api.Get($"/api/items/{TestApi.Id(new JsonObject { ["id"] = created["itemId"]!.GetValue<long>() })}");
        Assert.Equal("Row Z", item["cabinet"]!["rowName"]!.GetValue<string>());
        Assert.Equal(7, item["cabinet"]!["powerLimitKw"]!.GetValue<double>());
        Assert.Equal(7, item["gridCol"]!.GetValue<int>());
        Assert.Equal("planned", item["status"]!.GetValue<string>());

        // a refused new placement leaves no asset behind
        await api.Problem(await PlaceRaw(room, new { newItem = new { name = "N2", modelId = rackModel }, gridCol = 7, gridRow = 3 }), HttpStatusCode.Conflict);
        Assert.Equal(0, (await api.Get($"/api/items?locationId={room}&search=N2"))["total"]!.GetValue<int>());
    }

    [Fact]
    public async Task Only_floor_objects_of_this_room_can_be_placed()
    {
        var (room, make, rackModel) = await RoomWithPlanAsync();
        var cab = await api.CabinetAsync(room, rackModel);
        var srv = await api.MountAsync(await api.ServerModelAsync(make), cab, 1);
        await api.Problem(await PlaceRaw(room, new { itemId = srv, gridCol = 0, gridRow = 0 }), HttpStatusCode.Conflict);       // mounted
        var loose = TestApi.Id(await api.Post("/api/items", new { name = TestApi.U("S"), itemClass = "server", modelId = await api.ServerModelAsync(make), locationId = room }));
        await api.Problem(await PlaceRaw(room, new { itemId = loose, gridCol = 0, gridRow = 0 }), HttpStatusCode.BadRequest);  // servers do not stand on the floor
        var (_, other) = await api.RoomAsync();
        var elsewhere = await api.CabinetAsync(other, rackModel);
        var p = await api.Problem(await PlaceRaw(room, new { itemId = elsewhere, gridCol = 0, gridRow = 0 }), HttpStatusCode.Conflict);
        Assert.Contains("Change its location", p["detail"]!.GetValue<string>());
    }

    [Fact]
    public async Task Sensors_take_no_tiles_and_shrinking_the_room_is_checked()
    {
        var (room, make, rackModel) = await RoomWithPlanAsync();
        var cab = await api.CabinetAsync(room, rackModel);
        await api.Ok(await PlaceRaw(room, new { itemId = cab, gridCol = 8, gridRow = 0 }));
        var sensorModel = await api.ModelAsync(make, "sensor", "none");
        var sensor = TestApi.Id(await api.Post("/api/items", new { name = TestApi.U("TH"), itemClass = "sensor", modelId = sensorModel, locationId = room, sensorPosition = "room" }));
        await api.Ok(await PlaceRaw(room, new { itemId = sensor, gridCol = 8, gridRow = 1 }));                                   // on the rack's tile: fine

        var p = await api.Problem(await api.PutRaw($"/api/floorplans/{room}", new { lengthM = 4, widthM = 3 }), HttpStatusCode.Conflict);
        Assert.Contains("outside the room", p["detail"]!.GetValue<string>());
        var bigTiles = await api.Problem(await api.PutRaw($"/api/floorplans/{room}", new { lengthM = 6, widthM = 3, tileSizeM = 1.2 }), HttpStatusCode.Conflict);
        Assert.Contains("outside the room", bigTiles["detail"]!.GetValue<string>());   // col 8 does not exist with 5 columns
        await api.Put($"/api/floorplans/{room}", new { lengthM = 9, widthM = 3 });
    }

    [Fact]
    public async Task Sensor_can_sit_in_a_rack_and_archived_items_leave_the_plan()
    {
        var (room, make, rackModel) = await RoomWithPlanAsync();
        var name = TestApi.U("R");
        var cab = TestApi.Id(await api.Post("/api/items", new { name, itemClass = "cabinet", modelId = rackModel, locationId = room }));
        await api.Ok(await PlaceRaw(room, new { itemId = cab, gridCol = 0, gridRow = 0 }));
        var sensorModel = await api.ModelAsync(make, "sensor", "none");
        var sensor = await api.Post("/api/items", new { name = TestApi.U("TH"), itemClass = "sensor", modelId = sensorModel, cabinetId = cab, sensorPosition = "front_top" });
        Assert.Equal(cab, sensor["cabinetId"]!.GetValue<long>());
        await api.Problem(await api.PostRaw("/api/items", new { name = TestApi.U("TH"), itemClass = "sensor", modelId = sensorModel, cabinetId = cab, uPosition = 3 }), HttpStatusCode.BadRequest);

        await api.Put($"/api/items/{TestApi.Id(sensor)}/rack-position", new { cabinetId = (long?)null });
        await api.Put($"/api/items/{cab}", new { name, itemClass = "cabinet", modelId = rackModel, locationId = room, status = "archived" });
        Assert.Null((await api.Get($"/api/items/{cab}"))["gridCol"]);
    }

    [Fact]
    public async Task Background_png_dxf_dwg_and_pdf()
    {
        var (room, _, _) = await RoomWithPlanAsync();
        byte[] png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3];
        var plan = await Upload(room, png, "hall.png");
        Assert.Equal("png", plan["background"]!["displayType"]!.GetValue<string>());
        Assert.Equal(png, await api.Http.GetByteArrayAsync($"/api/floorplans/{room}/background", TestApi.Ct));

        var dxf = new netDxf.DxfDocument();
        dxf.Entities.Add(new netDxf.Entities.Line(new netDxf.Vector2(0, 0), new netDxf.Vector2(12000, 0)));
        dxf.Entities.Add(new netDxf.Entities.Line(new netDxf.Vector2(0, 0), new netDxf.Vector2(0, 9000)));
        dxf.Entities.Add(new netDxf.Entities.Circle(new netDxf.Vector2(6000, 4500), 500));
        dxf.Entities.Add(new netDxf.Entities.Text("DATA HALL <1>", new netDxf.Vector2(1000, 8000), 300));
        using var ms = new MemoryStream();
        dxf.Save(ms);
        plan = await Upload(room, ms.ToArray(), "hall.dxf");
        Assert.Equal("svg", plan["background"]!["displayType"]!.GetValue<string>());
        var svgResponse = await api.Http.GetAsync($"/api/floorplans/{room}/background", TestApi.Ct);
        Assert.Equal("image/svg+xml", svgResponse.Content.Headers.ContentType?.MediaType);
        var svg = await svgResponse.Content.ReadAsStringAsync(TestApi.Ct);
        Assert.Contains("viewBox=\"0 0 12000 9000\"", svg);
        Assert.Contains("DATA HALL &lt;1&gt;", svg);
        await api.Problem(await api.Http.PostAsync($"/api/floorplans/{room}/background", Form("not a drawing"u8.ToArray(), "x.dxf"), TestApi.Ct), HttpStatusCode.BadRequest);

        plan = await Upload(room, "AC1032 rest of a dwg"u8.ToArray(), "hall.dwg");
        Assert.False(plan["background"]!["displayable"]!.GetValue<bool>());
        await api.Problem(await api.Http.GetAsync($"/api/floorplans/{room}/background", TestApi.Ct), HttpStatusCode.Conflict);
        Assert.Equal(200, (int)(await api.Http.GetAsync($"/api/floorplans/{room}/background?original=true", TestApi.Ct)).StatusCode);

        await api.Problem(await api.Http.PostAsync($"/api/floorplans/{room}/background", Form("%PDF-1.7 x"u8.ToArray(), "hall.pdf"), TestApi.Ct), HttpStatusCode.BadRequest);
        var pdfForm = Form("%PDF-1.7 x"u8.ToArray(), "hall.pdf");
        pdfForm.Add(new ByteArrayContent(png), "png", "page1.png");
        plan = await api.Ok(await api.Http.PostAsync($"/api/floorplans/{room}/background", pdfForm, TestApi.Ct));
        Assert.Equal("pdf", plan["background"]!["type"]!.GetValue<string>());
        Assert.Equal("png", plan["background"]!["displayType"]!.GetValue<string>());

        Assert.Equal(HttpStatusCode.NoContent, (await api.Http.DeleteAsync($"/api/floorplans/{room}/background", TestApi.Ct)).StatusCode);
        Assert.Null((await api.Get($"/api/floorplans/{room}"))["background"]);
    }

    [Fact]
    public async Task Scene_lists_objects_with_rack_values_and_rack_sensors()
    {
        var (room, make, rackModel) = await RoomWithPlanAsync();
        var cab = await api.CabinetAsync(room, rackModel, powerLimitKw: 5, name: "R1");
        await api.Ok(await PlaceRaw(room, new { itemId = cab, gridCol = 2, gridRow = 1, rotationDeg = 180 }));
        await api.MountAsync(await api.ServerModelAsync(make, 2, typicalW: 500), cab, 1);
        var sensorModel = await api.ModelAsync(make, "sensor", "none");
        await api.Post("/api/items", new { name = TestApi.U("TH"), itemClass = "sensor", modelId = sensorModel, cabinetId = cab, sensorPosition = "front_top" });
        await api.CabinetAsync(room, rackModel, name: "R2");                                                              // unplaced

        var scene = await api.Get($"/api/floorplans/{room}/scene");
        Assert.Equal(10, scene["grid"]!["cols"]!.GetValue<int>());
        Assert.Equal(1, scene["unplacedCount"]!.GetValue<int>());
        var objects = scene["objects"]!.AsArray();
        var rack = objects.Single(o => o!["itemClass"]!.GetValue<string>() == "cabinet")!;
        Assert.Equal("C2–C3", rack["tiles"]!.GetValue<string>());
        Assert.Equal(1966.9, rack["heightMm"]!.GetValue<double>());
        Assert.Equal(2, rack["rack"]!["usedU"]!.GetValue<int>());
        Assert.Equal(0.5, rack["rack"]!["budgetedKw"]!.GetValue<double>());
        Assert.Equal(10, rack["rack"]!["budgetPct"]!.GetValue<double>());
        Assert.Equal("none", rack["alarm"]!["state"]!.GetValue<string>());
        Assert.Equal(20, rack["rack"]!["weightKg"]!.GetValue<double>());      // the one server
        Assert.Equal(2, rack["rack"]!["weightPct"]!.GetValue<double>());     // of the 1000 kg the rack may carry

        var sensor = objects.Single(o => o!["itemClass"]!.GetValue<string>() == "sensor")!;
        Assert.Equal(2.5, sensor["sensor"]!["x"]!.GetValue<double>());   // rotated 180°: the front is the top edge (row 1)
        Assert.Equal(1, sensor["sensor"]!["y"]!.GetValue<double>());
        Assert.Equal("R1", sensor["sensor"]!["cabinetName"]!.GetValue<string>());
    }

    [Fact]
    public async Task Find_lists_the_racks_that_hold_what_was_searched_for()
    {
        var (room, make, rackModel) = await RoomWithPlanAsync();
        var a = await api.CabinetAsync(room, rackModel, name: "R1");
        var b = await api.CabinetAsync(room, rackModel, name: "R2");
        var off = await api.CabinetAsync(room, rackModel, name: "R3");                                     // not on the plan
        await api.Ok(await PlaceRaw(room, new { itemId = a, gridCol = 2, gridRow = 1 }));
        await api.Ok(await PlaceRaw(room, new { itemId = b, gridCol = 3, gridRow = 1 }));
        var word = TestApi.U("Filer");
        var filer = TestApi.Id(await api.Post("/api/models", new { makeId = make, name = word, itemClass = "server", mounting = "rackable", ruHeight = 2 }));
        var strip = TestApi.Id(await api.Post("/api/models", new { makeId = make, name = word + " strip", itemClass = "rack_pdu", mounting = "zero_u" }));
        await api.MountAsync(filer, a, 1);
        await api.MountAsync(filer, a, 5);
        await api.MountAsync(strip, a, null, cls: "rack_pdu");                                            // takes no U: still counts
        await api.MountAsync(await api.ServerModelAsync(make), b, 1);                                     // another model
        await api.MountAsync(filer, off, 1);

        var found = (await api.Get($"/api/floorplans/{room}/find?search={word.ToLowerInvariant()}")).AsArray();
        var only = Assert.Single(found)!;
        Assert.Equal(a, only["cabinetId"]!.GetValue<long>());
        Assert.Equal(3, only["count"]!.GetValue<int>());
        Assert.Equal([2, 1], only["models"]!.AsArray().Select(m => m!["count"]!.GetValue<int>()));
        Assert.EndsWith(word, only["models"]![0]!["name"]!.GetValue<string>());                         // "Make Model"

        // the name of an asset is found as well, and listed by that name
        var named = TestApi.U("CoreSwitch");
        await api.MountAsync(await api.ServerModelAsync(make), b, 5, name: named);
        var byName = Assert.Single((await api.Get($"/api/floorplans/{room}/find?search={named[..^2].ToUpperInvariant()}")).AsArray())!;
        Assert.Equal(b, byName["cabinetId"]!.GetValue<long>());
        Assert.Equal(1, byName["count"]!.GetValue<int>());
        Assert.Equal(named, Assert.Single(byName["models"]!.AsArray())!["name"]!.GetValue<string>());

        // serial number, asset tag, management IP and host name find the asset; a customer is counted, with the rack itself
        var (serial, tag, host, customer) = (TestApi.U("SN"), TestApi.U("TAG"), TestApi.U("host"), TestApi.U("Tenant"));
        var server = await api.ServerModelAsync(make);
        var plain = TestApi.U("Box");
        await api.Post("/api/items", new { name = plain, itemClass = "server", modelId = server, cabinetId = b, uPosition = 9, face = "front", serialNo = serial, assetTag = tag, hostname = host, mgmtIp = "10.77.66.55", customer });
        await api.Post("/api/items", new { name = TestApi.U("Box"), itemClass = "server", modelId = server, cabinetId = b, uPosition = 11, face = "front", customer });
        await api.Put($"/api/items/{b}", new { name = "R2", itemClass = "cabinet", modelId = rackModel, locationId = room, status = "installed", customer });
        foreach (var text in new[] { serial, tag, host, "10.77.66" })
        {
            var hit = Assert.Single((await api.Get($"/api/floorplans/{room}/find?search={text.ToLowerInvariant()}")).AsArray())!;
            Assert.Equal(b, hit["cabinetId"]!.GetValue<long>());
            Assert.Equal(plain, Assert.Single(hit["models"]!.AsArray())!["name"]!.GetValue<string>());
        }
        var tenant = Assert.Single((await api.Get($"/api/floorplans/{room}/find?search={customer}")).AsArray())!;
        Assert.Equal(3, tenant["count"]!.GetValue<int>());                                              // two servers and the rack
        Assert.Equal(customer, Assert.Single(tenant["models"]!.AsArray())!["name"]!.GetValue<string>());
        Assert.Empty((await api.Get($"/api/floorplans/{room}/find?search=R2")).AsArray());               // a rack's name is not searched here

        Assert.Empty((await api.Get($"/api/floorplans/{room}/find?search=%25")).AsArray());              // a wildcard is plain text
        Assert.Empty((await api.Get($"/api/floorplans/{room}/find?search=x")).AsArray());                // one character finds nothing
    }

    [Fact]
    public async Task A_rack_with_its_own_size_stands_side_by_side_at_true_scale()
    {
        var (room, _, rackModel) = await RoomWithPlanAsync();
        var a = await api.CabinetAsync(room, rackModel, name: "R1");
        var b = await api.CabinetAsync(room, rackModel, name: "R2");
        await api.Ok(await PlaceRaw(room, new { itemId = a, gridCol = 2, gridRow = 1 }));

        // 800 mm wide on 600 mm tiles
        var sized = await api.Put($"/api/floorplans/{room}/placements/{a}/size", new { widthMm = 800 });
        Assert.Equal(1.3333, sized["footprintCols"]!.GetValue<double>());
        Assert.Equal("C2–D3", sized["tiles"]!.GetValue<string>());
        await api.Problem(await PlaceRaw(room, new { itemId = b, gridCol = 3, gridRow = 1 }), HttpStatusCode.Conflict);
        await api.Ok(await PlaceRaw(room, new { itemId = b, gridCol = 3.3333, gridRow = 1 }));   // side against side

        // no room for more: refused, and nothing changes
        var p = await api.Problem(await api.PutRaw($"/api/floorplans/{room}/placements/{a}/size", new { widthMm = 1000 }), HttpStatusCode.Conflict);
        Assert.Contains("overlaps R2", p["detail"]!.GetValue<string>());
        await api.Problem(await api.PutRaw($"/api/floorplans/{room}/placements/{a}/size", new { widthMm = 0 }), HttpStatusCode.BadRequest);

        var rack = (await api.Get($"/api/floorplans/{room}/scene"))["objects"]!.AsArray().Single(o => TestApi.Id(o!) == a)!;
        Assert.Equal(800, rack["widthMm"]!.GetValue<double>());
        Assert.Equal(1200, rack["depthMm"]!.GetValue<double>());
        Assert.Equal(800, rack["size"]!["widthMm"]!.GetValue<double>());
        Assert.Null(rack["size"]!["depthMm"]);
        Assert.Equal(600, rack["modelSize"]!["widthMm"]!.GetValue<double>());

        // the same size on the Assets page, and refused there for the same reason
        var item = await api.Get($"/api/items/{a}");
        Assert.Equal(800, item["widthMm"]!.GetValue<double>());
        object Body(double? w) => new { name = "R1", itemClass = "cabinet", modelId = rackModel, locationId = room, status = item["status"]!.GetValue<string>(), size = new { widthMm = w } };
        await api.Problem(await api.PutRaw($"/api/items/{a}", Body(1000)), HttpStatusCode.Conflict);
        var back = await api.Put($"/api/items/{a}", Body(null));
        Assert.Equal(600, back["widthMm"]!.GetValue<double>());                                   // emptied: the model's again
        Assert.Equal(2, back["gridCol"]!.GetValue<double>());                                     // and it did not move
    }

    [Fact]
    public async Task A_model_cannot_grow_onto_the_neighbour_of_a_placed_asset()
    {
        var (room, make, rackModel) = await RoomWithPlanAsync();
        var a = await api.CabinetAsync(room, rackModel, name: "R1");
        var b = await api.CabinetAsync(room, rackModel, name: "R2");
        await api.Ok(await PlaceRaw(room, new { itemId = a, gridCol = 0, gridRow = 0 }));
        await api.Ok(await PlaceRaw(room, new { itemId = b, gridCol = 1, gridRow = 0 }));
        object Model(double w, double d) => new { makeId = make, name = TestApi.U("Rack"), itemClass = "cabinet", mounting = "free_standing", widthMm = w, depthMm = d };

        var p = await api.Problem(await api.PutRaw($"/api/models/{rackModel}", Model(800, 1200)), HttpStatusCode.Conflict);
        Assert.Contains("would overlap", p["detail"]!.GetValue<string>());
        await api.Problem(await api.PutRaw($"/api/models/{rackModel}", Model(600, 3100)), HttpStatusCode.Conflict);   // the room is 3 m deep
        await api.Put($"/api/models/{rackModel}", Model(600, 1000));
    }

    [Fact]
    public async Task A_new_asset_is_placed_with_its_own_size_and_an_unplaced_one_keeps_it()
    {
        var (room, _, rackModel) = await RoomWithPlanAsync();
        var made = await api.Problem(await PlaceRaw(room, new { newItem = new { name = "W1", modelId = rackModel, size = new { widthMm = 800, depthMm = 1000 } }, gridCol = 1.5, gridRow = 0 }), HttpStatusCode.Created);
        Assert.Equal(1.3333, made["footprintCols"]!.GetValue<double>());
        Assert.Equal(1.6667, made["footprintRows"]!.GetValue<double>());
        Assert.Equal(HttpStatusCode.NoContent, (await api.Http.DeleteAsync($"/api/floorplans/{room}/placements/{made["itemId"]!.GetValue<long>()}", TestApi.Ct)).StatusCode);
        var unplaced = (await api.Get($"/api/floorplans/{room}/unplaced")).AsArray();
        Assert.Equal(800, unplaced[0]!["footprint"]!["widthMm"]!.GetValue<double>());
        var p = await api.Problem(await PlaceRaw(room, new { newItem = new { name = "W2", modelId = rackModel, size = new { heightMm = -1 } }, gridCol = 5, gridRow = 0 }), HttpStatusCode.BadRequest);
        Assert.NotNull(p["errors"]!["newItem.size.heightMm"]);
    }

    private async Task<JsonNode> Upload(long room, byte[] bytes, string name) =>
        await api.Ok(await api.Http.PostAsync($"/api/floorplans/{room}/background", Form(bytes, name), TestApi.Ct));

    private static MultipartFormDataContent Form(byte[] bytes, string name)
    {
        var file = new ByteArrayContent(bytes);
        file.Headers.ContentType = new MediaTypeHeaderValue("application/octet-stream");
        return new MultipartFormDataContent { { file, "file", name } };
    }

    private static StringContent Json(object o) => new(System.Text.Json.JsonSerializer.Serialize(o), System.Text.Encoding.UTF8, "application/json");
}
