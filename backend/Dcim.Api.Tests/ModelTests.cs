using System.Net;
using System.Text.Json.Nodes;
using System.Net.Http.Headers;

namespace Dcim.Api.Tests;

[Collection(ApiCollection.Name)]
public class ModelTests(DcimApiFactory factory)
{
    private readonly TestApi api = new(factory.CreateClient());

    [Fact]
    public async Task Cabinet_models_default_to_42U_and_rackable_models_need_a_height()
    {
        var make = await api.MakeAsync();
        var cab = await api.Post("/api/models", new { makeId = make, name = TestApi.U("Rack"), itemClass = "cabinet", mounting = "free_standing" });
        Assert.Equal(42, cab["totalU"]!.GetValue<int>());
        var p = await api.Problem(await api.PostRaw("/api/models", new { makeId = make, name = TestApi.U("S"), itemClass = "server", mounting = "rackable" }), HttpStatusCode.BadRequest);
        Assert.NotNull(p["errors"]!["ruHeight"]);
        await api.Problem(await api.PostRaw("/api/models", new { makeId = make, name = TestApi.U("C"), itemClass = "cabinet", mounting = "rackable", ruHeight = 1 }), HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task Model_list_filters_by_class_and_search()
    {
        var make = await api.MakeAsync();
        var id = await api.ServerModelAsync(make);
        var list = await api.Get($"/api/models?class=server&makeId={make}&search=Srv");
        Assert.Equal(1, list["total"]!.GetValue<int>());
        Assert.Equal(id, TestApi.Id(list["items"]![0]!));
    }

    [Fact]
    public async Task Image_upload_accepts_png_and_rejects_other_files_and_big_files()
    {
        var make = await api.MakeAsync();
        var model = await api.ServerModelAsync(make);
        byte[] png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0];

        var ok = await api.Ok(await api.Http.PostAsync($"/api/models/{model}/image?face=front", Form(png, "front.png"), TestApi.Ct));
        Assert.True(ok["hasFrontImage"]!.GetValue<bool>());
        var img = await api.Http.GetAsync($"/api/models/{model}/image?face=front", TestApi.Ct);
        Assert.Equal("image/png", img.Content.Headers.ContentType?.MediaType);

        await api.Problem(await api.Http.PostAsync($"/api/models/{model}/image?face=rear", Form("hello"u8.ToArray(), "x.png"), TestApi.Ct), HttpStatusCode.BadRequest);
        var big = new byte[2 * 1024 * 1024 + 10]; png.CopyTo(big, 0);
        await api.Problem(await api.Http.PostAsync($"/api/models/{model}/image?face=rear", Form(big, "big.png"), TestApi.Ct), HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task Templates_replace_the_whole_list()
    {
        var make = await api.MakeAsync();
        var model = await api.ModelAsync(make, "ups", "free_standing");
        await api.Put($"/api/models/{model}/point-templates", new object[]
        {
            new { name = "Load", role = "ups_load_pct", address = "40001", dataType = "uint16", unit = "%", defaultHigh = 80, defaultSeverity = "warning" },
            new { name = "Battery", role = "ups_battery_pct", address = "40002", dataType = "uint16", unit = "%" },
        });
        var list = await api.Put($"/api/models/{model}/point-templates", new object[] { new { name = "Mode", role = "ups_mode", address = "40010", dataType = "enum" } });
        Assert.Single(list.AsArray());
        await api.Problem(await api.PutRaw($"/api/models/{model}/point-templates", new object[] { new { name = "X", role = "other", address = "1", dataType = "bogus" } }), HttpStatusCode.BadRequest);

        var ports = await api.Put($"/api/models/{model}/power-port-templates", new object[]
            { new { name = "Input", portIndex = 1, kind = "inlet" }, new { name = "Out 1", portIndex = 1, kind = "outlet" } });
        Assert.Equal(2, ports.AsArray().Count);
        await api.Problem(await api.PutRaw($"/api/models/{model}/power-port-templates", new object[]
            { new { name = "A", portIndex = 1, kind = "inlet" }, new { name = "B", portIndex = 1, kind = "inlet" } }), HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task A_model_in_use_cannot_be_deleted()
    {
        var (_, room) = await api.RoomAsync();
        var make = await api.MakeAsync();
        var cabModel = await api.CabinetModelAsync(make);
        await api.CabinetAsync(room, cabModel);
        await api.Problem(await api.Http.DeleteAsync($"/api/models/{cabModel}", TestApi.Ct), HttpStatusCode.Conflict);
    }

    [Fact]
    public async Task Part_number_and_end_of_life_are_kept_and_the_search_finds_make_model_and_part_number()
    {
        var make = await api.MakeAsync();
        var makeName = (await api.Get("/api/makes")).AsArray().Single(m => TestApi.Id(m!) == make)!["name"]!.GetValue<string>();
        var part = TestApi.U("PN");
        var m = await api.Post("/api/models", new { makeId = make, name = "Edge 9", itemClass = "server", mounting = "rackable", ruHeight = 1, partNumber = $" {part} ", endOfLife = "2025-06-30" });
        Assert.Equal(part, m["partNumber"]!.GetValue<string>());
        Assert.Equal("2025-06-30", m["endOfLife"]!.GetValue<string>());
        foreach (var text in new[] { part, $"{makeName} Edge" })
            Assert.Equal(TestApi.Id(m), TestApi.Id((await api.Get($"/api/models?search={Uri.EscapeDataString(text)}&sort=-endOfLife"))["items"]!.AsArray().Single()!));
    }

    [Fact]
    public async Task A_copy_of_a_model_gets_its_points_ports_and_own_picture_files()
    {
        var make = await api.MakeAsync();
        var model = await api.ServerModelAsync(make);
        byte[] png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4];
        await api.Ok(await api.Http.PostAsync($"/api/models/{model}/image?face=front", Form(png, "front.png"), TestApi.Ct));
        await api.Put($"/api/models/{model}/point-templates", new object[] { new { name = "Inlet", role = "inlet_temp", address = "1.3.6", dataType = "gauge", scale = 0.1, unit = "°C", defaultHigh = 27, defaultSeverity = "warning" } });
        await api.Put($"/api/models/{model}/power-port-templates", new object[] { new { name = "PSU1", portIndex = 1, kind = "inlet", connector = "C14" } });

        var body = new { makeId = make, name = TestApi.U("Copy"), itemClass = "server", mounting = "rackable", ruHeight = 1 };
        var copy = await api.Post($"/api/models?copyFrom={model}", body);
        var id = TestApi.Id(copy);
        Assert.True(copy["hasFrontImage"]!.GetValue<bool>());
        Assert.False(copy["hasRearImage"]!.GetValue<bool>());
        var point = (await api.Get($"/api/models/{id}/point-templates")).AsArray().Single()!;
        Assert.Equal(("Inlet", 0.1, 27.0), (point["name"]!.GetValue<string>(), point["scale"]!.GetValue<double>(), point["defaultHigh"]!.GetValue<double>()));
        Assert.Equal("C14", (await api.Get($"/api/models/{id}/power-port-templates")).AsArray().Single()!["connector"]!.GetValue<string>());

        // the picture of the copy stays when the first model loses its own
        (await api.Http.DeleteAsync($"/api/models/{model}/image?face=front", TestApi.Ct)).EnsureSuccessStatusCode();
        Assert.Equal(png, await api.Http.GetByteArrayAsync($"/api/models/{id}/image?face=front", TestApi.Ct));
        await api.Problem(await api.PostRaw("/api/models?copyFrom=999999999", body with { name = TestApi.U("X") }), HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task The_catalogue_finds_models_by_words_and_part_number_and_imports_one_once()
    {
        async Task<JsonArray> Names(string query) => (await api.Get($"/api/models/catalogue?{query}"))["items"]!.AsArray();
        Assert.Equal("PowerEdge R760", (await Names("search=dell%20r760"))[0]!["name"]!.GetValue<string>());
        Assert.Equal("Catalyst 9300-48P", (await Names("search=c9300-48p"))[0]!["name"]!.GetValue<string>());
        Assert.All(await Names("make=apc&search=42u%20rack"), m => Assert.Equal("cabinet", m!["itemClass"]!.GetValue<string>()));
        var all = await api.Get("/api/models/catalogue?make=Cisco");
        Assert.Equal(100, all["items"]!.AsArray().Count);
        Assert.True(all["total"]!.GetValue<int>() > 500);
        Assert.Contains("Dell", (await api.Get("/api/models/catalogue/makes")).AsArray().Select(m => m!.GetValue<string>()));
        Assert.Empty(await Names("search=no-such-model-anywhere"));

        // a make nobody has yet, so the test does not depend on what the library holds
        var found = (await Names("search=Corvil")).First(m => m!["libraryId"] is null)!;
        var key = found["key"]!.GetValue<string>();
        await api.Problem(await api.PostRaw("/api/models/catalogue/import", new { key, itemClass = "crac" }), HttpStatusCode.BadRequest);
        var model = await api.Post("/api/models/catalogue/import", new { key, itemClass = "server" });
        Assert.Equal(("Corvil", "server", "rackable"), (model["makeName"]!.GetValue<string>(), model["itemClass"]!.GetValue<string>(), model["mounting"]!.GetValue<string>()));
        Assert.Equal(found["u"]!.GetValue<int>(), model["ruHeight"]!.GetValue<int>());
        Assert.Equal(found["fullDepth"]!.GetValue<bool>(), model["fullDepth"]!.GetValue<bool>());

        Assert.Contains(await Names("search=Corvil"), m => m!["libraryId"]?.GetValue<long>() == TestApi.Id(model));
        await api.Problem(await api.PostRaw("/api/models/catalogue/import", new { key }), HttpStatusCode.Conflict);
        await api.Problem(await api.PostRaw("/api/models/catalogue/import", new { key = "x/y" }), HttpStatusCode.BadRequest);
        (await api.Http.DeleteAsync($"/api/models/{TestApi.Id(model)}", TestApi.Ct)).EnsureSuccessStatusCode();
    }

    [Fact]
    public async Task A_rack_of_the_catalogue_keeps_its_size_and_a_power_strip_hangs_at_the_side()
    {
        async Task<JsonNode> Import(string make, string mounting)
        {
            var found = (await api.Get($"/api/models/catalogue?make={make}"))["items"]!.AsArray().First(m => m!["mounting"]!.GetValue<string>() == mounting && m["libraryId"] is null)!;
            var model = await api.Post("/api/models/catalogue/import", new { key = found["key"]!.GetValue<string>() });
            (await api.Http.DeleteAsync($"/api/models/{TestApi.Id(model)}", TestApi.Ct)).EnsureSuccessStatusCode();
            Assert.Equal(found["u"]!.GetValue<int>(), model[mounting == "zero_u" ? "ruHeight" : "totalU"]!.GetValue<int>());
            Assert.Equal(found["depthMm"]?.GetValue<double>(), model["depthMm"]?.GetValue<double>());
            return model;
        }
        Assert.Equal("cabinet", (await Import("APC", "free_standing"))["itemClass"]!.GetValue<string>());
        Assert.Equal("rack_pdu", (await Import("Raritan", "zero_u"))["itemClass"]!.GetValue<string>());
    }

    private static MultipartFormDataContent Form(byte[] bytes, string name)
    {
        var file = new ByteArrayContent(bytes);
        file.Headers.ContentType = new MediaTypeHeaderValue("application/octet-stream");
        return new MultipartFormDataContent { { file, "file", name } };
    }
}
