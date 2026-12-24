using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Dcim.Api.Tests;

/// <summary>Small HTTP helper + builders for test data. Names get a random suffix so tests never collide.</summary>
public sealed class TestApi(HttpClient http)
{
    public HttpClient Http => http;
    public static CancellationToken Ct => TestContext.Current.CancellationToken;
    public static string U(string s) => $"{s}-{Guid.NewGuid().ToString("N")[..6]}";

    public async Task<JsonNode> Ok(HttpResponseMessage r)
    {
        var body = await r.Content.ReadAsStringAsync(Ct);
        Assert.True(r.IsSuccessStatusCode, $"{(int)r.StatusCode} {r.RequestMessage?.Method} {r.RequestMessage?.RequestUri}: {body}");
        return body.Length == 0 ? new JsonObject() : JsonNode.Parse(body)!;
    }

    public async Task<JsonNode> Problem(HttpResponseMessage r, HttpStatusCode expected)
    {
        var body = await r.Content.ReadAsStringAsync(Ct);
        Assert.True(r.StatusCode == expected, $"Expected {(int)expected} but got {(int)r.StatusCode}: {body}");
        return JsonNode.Parse(body)!;
    }

    public async Task<JsonNode> Get(string url) => await Ok(await http.GetAsync(url, Ct));
    public async Task<JsonNode> Post(string url, object body) => await Ok(await http.PostAsJsonAsync(url, body, Ct));
    public async Task<JsonNode> Put(string url, object body) => await Ok(await http.PutAsJsonAsync(url, body, Ct));
    public Task<HttpResponseMessage> PostRaw(string url, object body) => http.PostAsJsonAsync(url, body, Ct);
    public Task<HttpResponseMessage> PutRaw(string url, object body) => http.PutAsJsonAsync(url, body, Ct);

    public static long Id(JsonNode n) => n["id"]!.GetValue<long>();

    // ---- builders ----
    public async Task<(long Site, long Room)> RoomAsync()
    {
        var site = Id(await Post("/api/locations", new { code = U("S"), name = U("Site"), level = "site" }));
        var building = Id(await Post("/api/locations", new { code = "B", name = U("Building"), level = "building", parentId = site }));
        var floor = Id(await Post("/api/locations", new { code = "L1", name = U("Level"), level = "floor", parentId = building }));
        var room = Id(await Post("/api/locations", new { code = "DH1", name = U("Data Hall"), level = "room", parentId = floor, spaceType = "white", canContainAssets = true, lengthM = 12, widthM = 9 }));
        return (site, room);
    }

    public async Task<long> MakeAsync() => Id(await Post("/api/makes", new { name = U("Make") }));

    public async Task<long> CabinetModelAsync(long make, int totalU = 42) =>
        Id(await Post("/api/models", new { makeId = make, name = U("Rack"), itemClass = "cabinet", mounting = "free_standing", totalU, weightKg = 120 }));

    public async Task<long> ServerModelAsync(long make, int ru = 2, string cls = "server", double typicalW = 400, double weightKg = 20, bool fullDepth = false) =>
        Id(await Post("/api/models", new { makeId = make, name = U("Srv"), itemClass = cls, mounting = "rackable", ruHeight = ru, typicalW, weightKg, fullDepth }));

    public async Task<long> ModelAsync(long make, string cls, string mounting, int? ru = null) =>
        Id(await Post("/api/models", new { makeId = make, name = U(cls), itemClass = cls, mounting, ruHeight = ru }));

    public async Task<long> CabinetAsync(long room, long model, double? powerLimitKw = 6, string? name = null) =>
        Id(await Post("/api/items", new { name = name ?? U("A"), itemClass = "cabinet", modelId = model, locationId = room, cabinet = new { powerLimitKw, maxWeightKg = 1000 } }));

    public Task<HttpResponseMessage> MountRaw(long model, long cabinet, int? u, string face = "front", string? rails = null, string cls = "server", string? name = null) =>
        PostRaw("/api/items", new { name = name ?? U("SRV"), itemClass = cls, modelId = model, cabinetId = cabinet, uPosition = u, face, rails });

    public async Task<long> MountAsync(long model, long cabinet, int? u, string face = "front", string? rails = null, string cls = "server", string? name = null) =>
        Id(await Ok(await MountRaw(model, cabinet, u, face, rails, cls, name)));

    public static JsonElement El(object o) => JsonSerializer.SerializeToElement(o);
}
