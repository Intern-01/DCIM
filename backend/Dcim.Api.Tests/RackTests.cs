using System.Net;

namespace Dcim.Api.Tests;

[Collection(ApiCollection.Name)]
public class RackTests(DcimApiFactory factory)
{
    private readonly TestApi api = new(factory.CreateClient());

    private async Task<(long Room, long Make, long Cabinet, long Server2U)> SetupAsync(int totalU = 42)
    {
        var (_, room) = await api.RoomAsync();
        var make = await api.MakeAsync();
        var cab = await api.CabinetAsync(room, await api.CabinetModelAsync(make, totalU));
        return (room, make, cab, await api.ServerModelAsync(make, 2));
    }

    [Fact]
    public async Task Item_must_fit_inside_the_cabinet()
    {
        var (_, _, cab, srv) = await SetupAsync();
        var p = await api.Problem(await api.MountRaw(srv, cab, 42), HttpStatusCode.Conflict);
        Assert.Contains("U43", p["detail"]!.GetValue<string>());
        await api.MountAsync(srv, cab, 41);                     // U41–U42 fits exactly
        await api.Problem(await api.MountRaw(srv, cab, null), HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task Overlap_on_the_same_face_is_rejected_but_other_face_is_allowed()
    {
        var (_, _, cab, srv) = await SetupAsync();
        await api.MountAsync(srv, cab, 10);                     // U10–U11 front
        var p = await api.Problem(await api.MountRaw(srv, cab, 11), HttpStatusCode.Conflict);
        Assert.Contains("overlaps", p["detail"]!.GetValue<string>());
        await api.MountAsync(srv, cab, 11, face: "back");       // back face is free
        await api.MountAsync(srv, cab, 20, rails: "both");      // free on both faces
    }

    [Fact]
    public async Task Both_rails_block_front_and_back()
    {
        var (_, _, cab, srv) = await SetupAsync();
        await api.MountAsync(srv, cab, 5, rails: "both");
        await api.Problem(await api.MountRaw(srv, cab, 6, face: "back"), HttpStatusCode.Conflict);
        await api.Problem(await api.MountRaw(srv, cab, 4, face: "front"), HttpStatusCode.Conflict);
    }

    [Fact]
    public async Task Zero_U_and_shelf_items_are_exempt_from_U_overlap()
    {
        var (_, make, cab, srv) = await SetupAsync();
        await api.MountAsync(srv, cab, 1);
        var pdu = await api.ModelAsync(make, "rack_pdu", "zero_u");
        await api.MountAsync(pdu, cab, null, cls: "rack_pdu");
        await api.MountAsync(pdu, cab, null, cls: "rack_pdu");
        var shelfItem = await api.ModelAsync(make, "network", "shelf", 1);
        await api.MountAsync(shelfItem, cab, 1, cls: "network");
        await api.Problem(await api.MountRaw(pdu, cab, 3, cls: "rack_pdu"), HttpStatusCode.BadRequest);

        var elevation = await api.Get($"/api/racks/{cab}/elevation");
        Assert.Equal(2, elevation["zeroU"]!.AsArray().Count);
    }

    [Fact]
    public async Task Elevation_and_item_carry_the_size_of_the_model()
    {
        var (_, room) = await api.RoomAsync();
        var make = await api.MakeAsync();
        var model = TestApi.Id(await api.Post("/api/models", new
        {
            makeId = make, name = $"Rack {Guid.NewGuid():N}", itemClass = "cabinet", mounting = "free_standing", totalU = 42, widthMm = 750, heightMm = 2000, depthMm = 1200,
        }));
        var cab = await api.CabinetAsync(room, model);
        var elevation = await api.Get($"/api/racks/{cab}/elevation");
        Assert.Equal(750, elevation["widthMm"]!.GetValue<double>());
        Assert.Equal(1200, elevation["depthMm"]!.GetValue<double>());
        var item = await api.Get($"/api/items/{cab}");
        Assert.Equal(2000, item["heightMm"]!.GetValue<double>());
    }

    [Fact]
    public async Task A_mounted_item_can_have_its_own_depth_and_a_copy_keeps_it()
    {
        var (_, room) = await api.RoomAsync();
        var make = await api.MakeAsync();
        var cab = await api.CabinetAsync(room, await api.CabinetModelAsync(make));
        var model = await api.ServerModelAsync(make);
        object Body(string cls, object size) => new { name = TestApi.U("S"), itemClass = cls, modelId = model, cabinetId = cab, uPosition = 1, face = "front", size };
        var srv = TestApi.Id(await api.Post("/api/items", Body("server", new { depthMm = 790 })));
        var elevation = await api.Get($"/api/racks/{cab}/elevation");
        Assert.Equal(790, elevation["items"]![0]!["depthMm"]!.GetValue<double>());
        var copy = (await api.Post($"/api/items/{srv}/clone", new { count = 1 })).AsArray()[0]!;
        Assert.Equal(790, copy["size"]!["depthMm"]!.GetValue<double>());

        var p = await api.Problem(await api.PostRaw("/api/items", Body("server", new { depthMm = 0 })), HttpStatusCode.BadRequest);
        Assert.NotNull(p["errors"]!["size.depthMm"]);
        var sensor = await api.ModelAsync(make, "sensor", "none");
        await api.Problem(await api.PostRaw("/api/items", new { name = TestApi.U("TH"), itemClass = "sensor", modelId = sensor, locationId = room, size = new { widthMm = 50 } }), HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task Free_standing_equipment_cannot_go_in_a_rack()
    {
        var (_, make, cab, _) = await SetupAsync();
        var ups = await api.ModelAsync(make, "ups", "free_standing");
        await api.Problem(await api.MountRaw(ups, cab, 1, cls: "ups"), HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task Moving_an_item_rechecks_the_rules_and_ignores_itself()
    {
        var (_, _, cab, srv) = await SetupAsync();
        var a = await api.MountAsync(srv, cab, 10);
        await api.MountAsync(srv, cab, 20);
        var moved = await api.Put($"/api/items/{a}/rack-position", new { cabinetId = cab, uPosition = 11, face = "front" });  // overlaps only itself
        Assert.Equal(11, moved["uPosition"]!.GetValue<int>());
        await api.Problem(await api.PutRaw($"/api/items/{a}/rack-position", new { cabinetId = cab, uPosition = 19 }), HttpStatusCode.Conflict);
        var unmounted = await api.Put($"/api/items/{a}/rack-position", new { cabinetId = (long?)null });
        Assert.Null(unmounted["uPosition"]);
    }

    [Fact]
    public async Task Reserved_U_blocks_placement_and_overlapping_reservations()
    {
        var (_, _, cab, srv) = await SetupAsync();
        await api.Post($"/api/racks/{cab}/reservations", new { uFrom = 30, uTo = 33, reservedFor = "Project X" });
        var p = await api.Problem(await api.MountRaw(srv, cab, 32), HttpStatusCode.Conflict);
        Assert.Contains("Project X", p["detail"]!.GetValue<string>());
        await api.Problem(await api.PostRaw($"/api/racks/{cab}/reservations", new { uFrom = 33, uTo = 35 }), HttpStatusCode.Conflict);
        await api.MountAsync(srv, cab, 10);
        await api.Problem(await api.PostRaw($"/api/racks/{cab}/reservations", new { uFrom = 11, uTo = 12 }), HttpStatusCode.Conflict);
    }

    [Fact]
    public async Task Elevation_summary_counts_used_free_largest_block_power_and_weight()
    {
        var (_, make, cab, srv2u) = await SetupAsync();          // 42U, 6 kW limit, 400 W / 20 kg per 2U server
        var srv1u = await api.ServerModelAsync(make, 1, typicalW: 250, weightKg: 10);
        await api.MountAsync(srv2u, cab, 1);                     // U1–2
        await api.MountAsync(srv2u, cab, 3);                     // U3–4
        await api.MountAsync(srv1u, cab, 10);                    // U10
        await api.MountAsync(srv2u, cab, 3, face: "back");       // same U on back: does not add used U
        await api.Post($"/api/racks/{cab}/reservations", new { uFrom = 20, uTo = 21 });

        var e = await api.Get($"/api/racks/{cab}/elevation");
        var s = e["summary"]!;
        Assert.Equal(42, s["totalU"]!.GetValue<int>());
        Assert.Equal(5, s["usedU"]!.GetValue<int>());
        Assert.Equal(37, s["freeU"]!.GetValue<int>());
        Assert.Equal(2, s["reservedU"]!.GetValue<int>());
        Assert.Equal(21, s["largestFreeBlockU"]!.GetValue<int>());          // U22–U42
        Assert.Equal(4, s["itemCount"]!.GetValue<int>());
        Assert.Equal(1450, s["budgetedW"]!.GetValue<double>());
        Assert.Equal(24.2, s["budgetPct"]!.GetValue<double>());
        Assert.Equal(70, s["weightKg"]!.GetValue<double>());
        Assert.Equal(Math.Round(1450 * 3.412), s["budgetedBtu"]!.GetValue<double>());
        Assert.Equal(26.1, s["ampsCapacity"]!.GetValue<double>());
        Assert.Null(s["measuredKw"]);
        Assert.Equal([10, 3, 3, 1], e["items"]!.AsArray().Select(i => i!["uPosition"]!.GetValue<int>()));
    }

    [Fact]
    public async Task Elevation_items_say_which_model_images_exist()
    {
        var (_, _, cab, srv) = await SetupAsync();
        var item = await api.MountAsync(srv, cab, 5);
        byte[] png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0];
        var form = new MultipartFormDataContent();
        var part = new ByteArrayContent(png);
        part.Headers.ContentType = new System.Net.Http.Headers.MediaTypeHeaderValue("image/png");
        form.Add(part, "file", "front.png");
        await api.Ok(await api.Http.PostAsync($"/api/models/{srv}/image?face=front", form, TestApi.Ct));

        var row = (await api.Get($"/api/racks/{cab}/elevation"))["items"]!.AsArray().Single(i => TestApi.Id(i!) == item)!;
        Assert.Equal(srv, row["modelId"]!.GetValue<long>());
        Assert.True(row["hasFrontImage"]!.GetValue<bool>());
        Assert.False(row["hasRearImage"]!.GetValue<bool>());
    }
}
