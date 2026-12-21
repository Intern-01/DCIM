using System.Net;

namespace Dcim.Api.Tests;

[Collection(ApiCollection.Name)]
public class LocationTests(DcimApiFactory factory)
{
    private readonly TestApi api = new(factory.CreateClient());

    [Fact]
    public async Task Tree_shows_site_building_floor_room()
    {
        var (site, room) = await api.RoomAsync();
        var tree = (await api.Get("/api/locations/tree")).AsArray();
        var s = tree.Single(n => TestApi.Id(n!) == site)!;
        var r = s["children"]![0]!["children"]![0]!["children"]![0]!;
        Assert.Equal(room, TestApi.Id(r));
        Assert.Equal("room", r["level"]!.GetValue<string>());
        var dto = await api.Get($"/api/locations/{room}");
        Assert.Contains(" › ", dto["path"]!.GetValue<string>());
    }

    [Fact]
    public async Task Code_must_be_unique_within_parent_and_name_unique_overall()
    {
        var (site, _) = await api.RoomAsync();
        await api.Post("/api/locations", new { code = "X1", name = TestApi.U("B"), level = "building", parentId = site });
        await api.Problem(await api.PostRaw("/api/locations", new { code = "X1", name = TestApi.U("B"), level = "building", parentId = site }), HttpStatusCode.Conflict);
        var name = TestApi.U("Same");
        await api.Post("/api/locations", new { code = "X2", name, level = "building", parentId = site });
        await api.Problem(await api.PostRaw("/api/locations", new { code = "X3", name, level = "building", parentId = site }), HttpStatusCode.Conflict);
    }

    [Fact]
    public async Task Levels_must_go_downwards_and_rooms_with_assets_cannot_have_children()
    {
        var (site, room) = await api.RoomAsync();
        await api.Problem(await api.PostRaw("/api/locations", new { code = "R", name = TestApi.U("R"), level = "site", parentId = site }), HttpStatusCode.BadRequest);
        await api.Problem(await api.PostRaw("/api/locations", new { code = "R", name = TestApi.U("R"), level = "room", parentId = room }), HttpStatusCode.BadRequest);
        var p = await api.Problem(await api.PostRaw("/api/locations", new { code = "F", name = TestApi.U("F"), level = "floor" }), HttpStatusCode.BadRequest);
        Assert.NotNull(p["errors"]!["parentId"]);
    }

    [Fact]
    public async Task Delete_is_blocked_by_installed_items_but_removes_planned_ones()
    {
        var (_, room) = await api.RoomAsync();
        var make = await api.MakeAsync();
        var cabModel = await api.CabinetModelAsync(make);
        var cab = await api.CabinetAsync(room, cabModel);
        await api.Put($"/api/items/{cab}", new { name = TestApi.U("A"), itemClass = "cabinet", modelId = cabModel, locationId = room, status = "installed" });
        await api.Problem(await api.Http.DeleteAsync($"/api/locations/{room}", TestApi.Ct), HttpStatusCode.Conflict);

        var (_, room2) = await api.RoomAsync();
        var planned = await api.CabinetAsync(room2, cabModel);
        Assert.Equal(HttpStatusCode.NoContent, (await api.Http.DeleteAsync($"/api/locations/{room2}", TestApi.Ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await api.Http.GetAsync($"/api/items/{planned}", TestApi.Ct)).StatusCode);
    }

    [Fact]
    public async Task Rows_belong_to_rooms_and_names_are_unique_per_room()
    {
        var (site, room) = await api.RoomAsync();
        var row = await api.Post($"/api/locations/{room}/rows", new { name = "A", aisleType = "cold" });
        Assert.Equal("cold", row["aisleType"]!.GetValue<string>());
        await api.Problem(await api.PostRaw($"/api/locations/{room}/rows", new { name = "A" }), HttpStatusCode.Conflict);
        await api.Problem(await api.PostRaw($"/api/locations/{site}/rows", new { name = "A" }), HttpStatusCode.BadRequest);
        Assert.Single((await api.Get($"/api/locations/{room}/rows")).AsArray());
    }
}
