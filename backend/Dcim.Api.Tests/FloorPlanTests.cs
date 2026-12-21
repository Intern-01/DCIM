using System.Net;
using System.Net.Http.Headers;
using System.Text.Json.Nodes;
using Dcim.Api.Database.Entities;
using Dcim.Api.Modules.FloorPlans;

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
        Assert.Equal((3, 2), FloorPlanGeometry.Footprint(ItemClasses.Crac, null, 0.6, 0));       // default 1800 × 900
        Assert.Equal((1, 1), FloorPlanGeometry.Footprint(ItemClasses.Sensor, null, 0.6, 0));
        Assert.Equal(1966.9, FloorPlanGeometry.HeightMm(ItemClasses.Cabinet, null, 42));        // 42 × 44.45 + 100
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

    [Fact]
    public async Task Plan_returns_grid_and_labels_and_404_until_set_up()
    {
        var (_, room) = await api.RoomAsync();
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

        var sensor = objects.Single(o => o!["itemClass"]!.GetValue<string>() == "sensor")!;
        Assert.Equal(2.5, sensor["sensor"]!["x"]!.GetValue<double>());   // rotated 180°: the front is the top edge (row 1)
        Assert.Equal(1, sensor["sensor"]!["y"]!.GetValue<double>());
        Assert.Equal("R1", sensor["sensor"]!["cabinetName"]!.GetValue<string>());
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
