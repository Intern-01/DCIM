using System.Net;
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

    private static MultipartFormDataContent Form(byte[] bytes, string name)
    {
        var file = new ByteArrayContent(bytes);
        file.Headers.ContentType = new MediaTypeHeaderValue("application/octet-stream");
        return new MultipartFormDataContent { { file, "file", name } };
    }
}
