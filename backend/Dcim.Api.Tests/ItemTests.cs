using System.Net;
using System.Text.Json;
using Dcim.Api.Database.Entities;
using Microsoft.EntityFrameworkCore;

namespace Dcim.Api.Tests;

[Collection(ApiCollection.Name)]
public class ItemTests(DcimApiFactory factory)
{
    private readonly TestApi api = new(factory.CreateClient());

    [Fact]
    public async Task Name_model_class_and_location_are_required()
    {
        var p = await api.Problem(await api.PostRaw("/api/items", new { }), HttpStatusCode.BadRequest);
        var errors = p["errors"]!.AsObject().Select(e => e.Key).ToList();
        Assert.Contains("name", errors);
        Assert.Contains("itemClass", errors);
        Assert.Contains("modelId", errors);
        Assert.Contains("locationId", errors);
    }

    [Fact]
    public async Task Model_class_must_match_and_location_must_hold_assets()
    {
        var (site, room) = await api.RoomAsync();
        var make = await api.MakeAsync();
        var server = await api.ServerModelAsync(make);
        await api.Problem(await api.PostRaw("/api/items", new { name = "X", itemClass = "network", modelId = server, locationId = room }), HttpStatusCode.BadRequest);
        await api.Problem(await api.PostRaw("/api/items", new { name = "X", itemClass = "server", modelId = server, locationId = site }), HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task Notes_are_kept_and_the_device_filter_leaves_out_racks()
    {
        var (_, room) = await api.RoomAsync();
        var make = await api.MakeAsync();
        await api.CabinetAsync(room, await api.CabinetModelAsync(make));
        var server = await api.ServerModelAsync(make);
        var item = await api.Post("/api/items", new { name = "NOTED-1", itemClass = "server", modelId = server, locationId = room, notes = " Spare fan in the drawer.\nCall the vendor first. " });
        Assert.Equal("Spare fan in the drawer.\nCall the vendor first.", (await api.Get($"/api/items/{TestApi.Id(item)}"))["notes"]!.GetValue<string>());

        var devices = await api.Get($"/api/items/by-location?class=device&locationId={room}");
        Assert.Equal("NOTED-1", devices["items"]!.AsArray().Single()!["name"]!.GetValue<string>());
        Assert.Contains("Spare fan in the drawer.", await api.Http.GetStringAsync($"/api/items/export?format=csv&class=device&locationId={room}", TestApi.Ct));
    }

    [Fact]
    public async Task Creating_cabinets_and_power_equipment_creates_their_details_and_ports()
    {
        var (_, room) = await api.RoomAsync();
        var make = await api.MakeAsync();
        var cab = await api.Get($"/api/items/{await api.CabinetAsync(room, await api.CabinetModelAsync(make, 47), 8)}");
        Assert.Equal(47, cab["cabinet"]!["totalU"]!.GetValue<int>());
        Assert.Equal(8, cab["cabinet"]!["powerLimitKw"]!.GetValue<double>());

        var upsModel = await api.ModelAsync(make, "ups", "free_standing");
        await api.Put($"/api/models/{upsModel}/power-port-templates", new object[]
            { new { name = "Input", portIndex = 1, kind = "inlet" }, new { name = "Out 1", portIndex = 1, kind = "outlet" }, new { name = "Out 2", portIndex = 2, kind = "outlet" } });
        var ups = await api.Post("/api/items", new { name = TestApi.U("UPS"), itemClass = "ups", modelId = upsModel, locationId = room, power = new { ratingKva = 200, phase = 3 } });
        Assert.Equal(200, ups["power"]!["ratingKva"]!.GetValue<double>());
        var genModel = await api.ModelAsync(make, "generator", "free_standing");
        var gen = await api.Post("/api/items", new { name = TestApi.U("GEN"), itemClass = "generator", modelId = genModel, locationId = room, power = new { fuelTankL = 1000, fuelUseLPerKwh = 0.3 } });
        Assert.Equal(0.3, gen["power"]!["fuelUseLPerKwh"]!.GetValue<double>());
        var bad = await api.Problem(await api.PostRaw("/api/items", new { name = TestApi.U("GEN"), itemClass = "generator", modelId = genModel, locationId = room, power = new { fuelUseLPerKwh = 0 } }), HttpStatusCode.BadRequest);
        Assert.NotNull(bad["errors"]!["power.fuelUseLPerKwh"]);
        Assert.Equal(3, ups["powerPorts"]!.AsArray().Count);
    }

    [Fact]
    public async Task Installed_items_cannot_be_deleted_until_archived()
    {
        var (_, room) = await api.RoomAsync();
        var make = await api.MakeAsync();
        var model = await api.CabinetModelAsync(make);
        var name = TestApi.U("A");
        var id = TestApi.Id(await api.Post("/api/items", new { name, itemClass = "cabinet", modelId = model, locationId = room, status = "installed" }));
        await api.Problem(await api.Http.DeleteAsync($"/api/items/{id}", TestApi.Ct), HttpStatusCode.Conflict);
        await api.Put($"/api/items/{id}", new { name, itemClass = "cabinet", modelId = model, locationId = room, status = "archived" });
        Assert.Equal(HttpStatusCode.NoContent, (await api.Http.DeleteAsync($"/api/items/{id}", TestApi.Ct)).StatusCode);
    }

    [Fact]
    public async Task Admin_required_fields_and_custom_fields_are_enforced()
    {
        var (_, room) = await api.RoomAsync();
        var make = await api.MakeAsync();
        var model = await api.ModelAsync(make, "storage", "rackable", 2);
        var (scope, db) = factory.NewDb();
        using var _ = scope;
        var required = new RequiredField { ItemClass = "storage", FieldName = "serial_no" };
        var tier = new CustomFieldDef { Label = TestApi.U("Tier"), FieldType = "select", Options = "[\"Gold\",\"Silver\"]", ItemClasses = ["storage"], IsRequired = true };
        var tag = new CustomFieldDef { Label = TestApi.U("Contract"), FieldType = "text", ItemClasses = ["storage"], IsUnique = true };
        var size = new CustomFieldDef { Label = TestApi.U("TB"), FieldType = "number", ItemClasses = ["storage"] };
        db.AddRange(required, tier, tag, size);
        await db.SaveChangesAsync(TestApi.Ct);
        try
        {
            var p = await api.Problem(await api.PostRaw("/api/items", new { name = "ST", itemClass = "storage", modelId = model, locationId = room }), HttpStatusCode.BadRequest);
            Assert.NotNull(p["errors"]!["serialNo"]);

            p = await api.Problem(await api.PostRaw("/api/items", new { name = "ST", itemClass = "storage", modelId = model, locationId = room, serialNo = "S1" }), HttpStatusCode.BadRequest);
            Assert.NotNull(p["errors"]![$"customFields.{tier.Id}"]);

            p = await api.Problem(await api.PostRaw("/api/items", new
            {
                name = "ST", itemClass = "storage", modelId = model, locationId = room, serialNo = "S1",
                customFields = new Dictionary<string, object> { [tier.Id.ToString()] = "Bronze", [size.Id.ToString()] = "lots" },
            }), HttpStatusCode.BadRequest);
            Assert.NotNull(p["errors"]![$"customFields.{tier.Id}"]);
            Assert.NotNull(p["errors"]![$"customFields.{size.Id}"]);

            var contract = TestApi.U("C");
            var ok = await api.Post("/api/items", new
            {
                name = TestApi.U("ST"), itemClass = "storage", modelId = model, locationId = room, serialNo = "S1",
                customFields = new Dictionary<string, object> { [tier.Id.ToString()] = "Gold", [tag.Id.ToString()] = contract, [size.Id.ToString()] = "12.5" },
            });
            Assert.Equal(12.5, ok["customFields"]![size.Id.ToString()]!.GetValue<double>());

            p = await api.Problem(await api.PostRaw("/api/items", new
            {
                name = TestApi.U("ST"), itemClass = "storage", modelId = model, locationId = room, serialNo = "S2",
                customFields = new Dictionary<string, object> { [tier.Id.ToString()] = "Gold", [tag.Id.ToString()] = contract },
            }), HttpStatusCode.BadRequest);
            Assert.Contains("already used", p["errors"]![$"customFields.{tag.Id}"]![0]!.GetValue<string>());
        }
        finally
        {
            await db.Items.Where(i => i.ItemClass == "storage" && i.ModelId == model).ExecuteDeleteAsync(TestApi.Ct);
            db.RemoveRange(required, tier, tag, size);
            await db.SaveChangesAsync(TestApi.Ct);
        }
    }

    [Fact]
    public async Task List_filters_by_location_subtree_class_and_search_and_sorts()
    {
        var (site, room) = await api.RoomAsync();
        var make = await api.MakeAsync();
        var cabModel = await api.CabinetModelAsync(make);
        var srv = await api.ServerModelAsync(make, 1);
        var cab = await api.CabinetAsync(room, cabModel, name: "RACK-B");
        await api.MountAsync(srv, cab, 1, name: "web-01");
        await api.MountAsync(srv, cab, 2, name: "db-01");

        var all = await api.Get($"/api/items?locationId={site}&sort=-name");
        Assert.Equal(3, all["total"]!.GetValue<int>());
        Assert.Equal("web-01", all["items"]![0]!["name"]!.GetValue<string>());
        Assert.Contains("›", all["items"]![0]!["locationPath"]!.GetValue<string>());
        var servers = await api.Get($"/api/items?locationId={site}&class=server&search=db");
        Assert.Equal("db-01", servers["items"]!.AsArray().Single()!["name"]!.GetValue<string>());
        Assert.Equal("RACK-B", servers["items"]![0]!["cabinetName"]!.GetValue<string>());
    }

    [Fact]
    public async Task By_location_gives_every_match_with_the_row_of_its_cabinet()
    {
        var (site, room) = await api.RoomAsync();
        var row = (await api.Post($"/api/locations/{room}/rows", new { name = "A", aisleType = "cold" }))["id"]!.GetValue<long>();
        var make = await api.MakeAsync();
        var cabModel = await api.CabinetModelAsync(make);
        var srv = await api.ServerModelAsync(make, 1);
        var cab = (await api.Post("/api/items", new { name = "A01", itemClass = "cabinet", modelId = cabModel, locationId = room, status = "installed", cabinet = new { rowId = row } }))["id"]!.GetValue<long>();
        var loose = await api.CabinetAsync(room, cabModel, name: "Z01");
        await api.MountAsync(srv, cab, 1, name: "web-01");
        await api.MountAsync(srv, loose, 1, name: "web-02");

        var all = await api.Get($"/api/items/by-location?locationId={site}");
        Assert.Equal(4, all["total"]!.GetValue<int>());
        string? RowOf(string name) => all["items"]!.AsArray().Single(i => i!["name"]!.GetValue<string>() == name)!["rowName"]?.GetValue<string>();
        Assert.Equal("A", RowOf("A01"));
        Assert.Equal("A", RowOf("web-01"));
        Assert.Null(RowOf("Z01"));
        Assert.Null(RowOf("web-02"));

        // a filter does not change how full a cabinet is, and only cabinets carry it
        await api.MountAsync(await api.ServerModelAsync(make, 2), cab, 5, name: "database");
        var cabinets = (await api.Get($"/api/items/by-location?locationId={site}&class=cabinet"))["items"]!.AsArray();
        Assert.Equal([3, 1], cabinets.OrderBy(c => c!["name"]!.GetValue<string>()).Select(c => c!["usedU"]!.GetValue<int>()));
        Assert.All(cabinets, c => Assert.Equal(42, c!["totalU"]!.GetValue<int>()));
        Assert.Null(all["items"]!.AsArray().Single(i => i!["name"]!.GetValue<string>() == "web-01")!["usedU"]);
        static IEnumerable<System.Text.Json.Nodes.JsonNode> Flat(System.Text.Json.Nodes.JsonNode? list) =>
            list!.AsArray().SelectMany(l => Flat(l!["children"]).Prepend(l));
        var place = Flat(await api.Get("/api/locations/tree")).Single(l => l["id"]!.GetValue<long>() == room);
        Assert.Equal(2, place["rackCount"]!.GetValue<int>());
        Assert.Equal(5, place["itemCount"]!.GetValue<int>());

        var servers = await api.Get($"/api/items/by-location?locationId={site}&class=server&search=01");
        Assert.Equal("web-01", servers["items"]!.AsArray().Single()!["name"]!.GetValue<string>());
        Assert.Equal("A01", servers["items"]![0]!["cabinetName"]!.GetValue<string>());
    }

    [Fact]
    public async Task Clone_makes_numbered_copies_and_a_cabinet_with_contents()
    {
        var (_, room) = await api.RoomAsync();
        var make = await api.MakeAsync();
        var cabModel = await api.CabinetModelAsync(make);
        var srv = await api.ServerModelAsync(make, 2);
        var cab = await api.CabinetAsync(room, cabModel, name: "A01");
        await api.Post("/api/items", new { name = "SRV-1", itemClass = "server", modelId = srv, cabinetId = cab, uPosition = 10, serialNo = "SN-1", status = "installed" });
        await api.MountAsync(srv, cab, 20, name: "SRV-2");

        var copies = (await api.Post($"/api/items/{cab}/clone", new { count = 2, withContents = true })).AsArray();
        Assert.Equal(["A01-copy-1", "A01-copy-2"], copies.Select(c => c!["name"]!.GetValue<string>()));
        var copyId = TestApi.Id(copies[0]!);
        var elevation = await api.Get($"/api/racks/{copyId}/elevation");
        var items = elevation["items"]!.AsArray();
        Assert.Equal(2, items.Count);
        Assert.Equal([20, 10], items.Select(i => i!["uPosition"]!.GetValue<int>()));
        Assert.All(items, i => Assert.Equal("planned", i!["status"]!.GetValue<string>()));
        Assert.Contains(items, i => i!["name"]!.GetValue<string>() == "SRV-1-copy-1");

        var serverCopy = await api.Get($"/api/items/{TestApi.Id(items.First(i => i!["name"]!.GetValue<string>() == "SRV-1-copy-1")!)}");
        Assert.Null(serverCopy["serialNo"]);

        var single = (await api.Post($"/api/items/{TestApi.Id(items[0]!)}/clone", new { count = 1 })).AsArray();
        Assert.Null(single[0]!["cabinetId"]);   // a copy of a mounted item is not mounted
    }

    [Fact]
    public async Task Bulk_patch_changes_all_or_nothing_and_history_records_changes()
    {
        var (_, room) = await api.RoomAsync();
        var make = await api.MakeAsync();
        var cabModel = await api.CabinetModelAsync(make);
        var a = await api.CabinetAsync(room, cabModel);
        var b = await api.CabinetAsync(room, cabModel);

        var r = await api.Ok(await api.Http.PatchAsync("/api/items/bulk", JsonContent(new { ids = new[] { a, b }, changes = new { customer = "Finance", status = "installed" } }), TestApi.Ct));
        Assert.Equal(2, r["updated"]!.GetValue<int>());
        await api.Problem(await api.Http.PatchAsync("/api/items/bulk", JsonContent(new { ids = new[] { a, 999999 }, changes = new { customer = "X" } }), TestApi.Ct), HttpStatusCode.BadRequest);
        Assert.Equal("Finance", (await api.Get($"/api/items/{a}"))["customer"]!.GetValue<string>());

        var history = await api.Get($"/api/items/{a}/history");
        var entries = history["items"]!.AsArray();
        Assert.Contains(entries, e => e!["action"]!.GetValue<string>() == "update" && e["field"]!.GetValue<string>() == "customer" && e["newValue"]!.GetValue<string>() == "Finance");
        Assert.Contains(entries, e => e!["action"]!.GetValue<string>() == "create" && e["field"]!.GetValue<string>() == "name");
    }

    [Fact]
    public async Task An_asset_tag_belongs_to_one_asset()
    {
        var (_, room) = await api.RoomAsync();
        var (_, otherRoom) = await api.RoomAsync();
        var model = await api.CabinetModelAsync(await api.MakeAsync());
        var tag = TestApi.U("Tag");
        object Rack(string name, long location, string? assetTag) => new { name, itemClass = "cabinet", modelId = model, locationId = location, assetTag };

        var first = TestApi.Id(await api.Post("/api/items", Rack("TAG-A", room, tag)));
        var second = TestApi.Id(await api.Post("/api/items", Rack("TAG-B", otherRoom, null)));
        TestApi.Id(await api.Post("/api/items", Rack("TAG-C", otherRoom, "  ")));                    // any number of assets without a tag

        var p = await api.Problem(await api.PutRaw($"/api/items/{second}", Rack("TAG-B", otherRoom, $" {tag.ToUpperInvariant()} ")), HttpStatusCode.BadRequest);
        Assert.Contains("already used by TAG-A", p["errors"]!["assetTag"]![0]!.GetValue<string>());
        await api.Put($"/api/items/{first}", Rack("TAG-A", room, tag));                               // its own tag
        await api.Put($"/api/items/{first}", Rack("TAG-A", room, null));
        await api.Put($"/api/items/{second}", Rack("TAG-B", otherRoom, tag));                         // free again
    }

    [Fact]
    public async Task The_list_by_location_carries_the_power_of_racks()
    {
        var (_, room) = await api.RoomAsync();
        var make = await api.MakeAsync();
        var cab = await api.CabinetAsync(room, await api.CabinetModelAsync(make), powerLimitKw: 5);
        await api.CabinetAsync(room, await api.CabinetModelAsync(make), powerLimitKw: null, name: "NO-LIMIT");
        var server = await api.ServerModelAsync(make, typicalW: 400);
        await api.MountAsync(server, cab, 1);
        await api.MountAsync(server, cab, 3);

        var rows = (await api.Get($"/api/items/by-location?locationId={room}"))["items"]!.AsArray();
        var rack = rows.Single(r => r!["id"]!.GetValue<long>() == cab)!;
        Assert.Equal(0.8, rack["budgetedKw"]!.GetValue<double>());
        Assert.Equal(5, rack["powerLimitKw"]!.GetValue<double>());
        Assert.Null(rack["measuredKw"]);                                                              // no PDU measures it
        Assert.Null(rows.Single(r => r!["name"]!.GetValue<string>() == "NO-LIMIT")!["powerLimitKw"]);
        Assert.All(rows.Where(r => r!["itemClass"]!.GetValue<string>() == "server"), r => Assert.Null(r!["budgetedKw"]));
    }

    [Fact]
    public async Task Attachments_upload_download_and_delete()
    {
        var (_, room) = await api.RoomAsync();
        var make = await api.MakeAsync();
        var cab = await api.CabinetAsync(room, await api.CabinetModelAsync(make));
        var form = new MultipartFormDataContent { { new ByteArrayContent("datasheet"u8.ToArray()), "file", "spec.pdf" }, { new StringContent("datasheet"), "kind" } };
        var att = await api.Ok(await api.Http.PostAsync($"/api/items/{cab}/attachments", form, TestApi.Ct));
        Assert.Equal("spec.pdf", att["fileName"]!.GetValue<string>());
        Assert.Equal("datasheet", await api.Http.GetStringAsync($"/api/attachments/{TestApi.Id(att)}", TestApi.Ct));
        Assert.Equal(1, (await api.Get($"/api/items/{cab}"))["attachmentCount"]!.GetValue<int>());
        Assert.Equal(HttpStatusCode.NoContent, (await api.Http.DeleteAsync($"/api/attachments/{TestApi.Id(att)}", TestApi.Ct)).StatusCode);
        var bad = new MultipartFormDataContent { { new ByteArrayContent([1]), "file", "x.bin" }, { new StringContent("selfie"), "kind" } };
        await api.Problem(await api.Http.PostAsync($"/api/items/{cab}/attachments", bad, TestApi.Ct), HttpStatusCode.BadRequest);
    }

    private static StringContent JsonContent(object o) => new(JsonSerializer.Serialize(o), System.Text.Encoding.UTF8, "application/json");
}
