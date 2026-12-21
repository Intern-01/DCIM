using System.Net;
using System.Text.Json;

namespace Dcim.Api.Tests;

[Collection(ApiCollection.Name)]
public class ApiTests(DcimApiFactory factory)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Health_is_healthy_with_postgres_and_questdb()
    {
        using var client = factory.CreateClient();
        var response = await client.GetAsync("/api/health", Ct);
        var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(Ct)).RootElement;

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("Healthy", json.GetProperty("status").GetString());
        var names = json.GetProperty("checks").EnumerateArray().Select(c => c.GetProperty("name").GetString()).ToList();
        Assert.Equal(["postgres", "questdb"], names);
    }

    [Fact]
    public async Task OpenApi_lists_the_endpoints_and_Scalar_page_loads()
    {
        using var client = factory.CreateClient();
        var doc = JsonDocument.Parse(await client.GetStringAsync("/openapi/v1.json", Ct)).RootElement;
        var paths = doc.GetProperty("paths").EnumerateObject().Select(p => p.Name).ToList();
        Assert.Contains("/api/system/info", paths);
        Assert.Contains("/api/ping", paths);

        var scalar = await client.GetAsync("/scalar", Ct);
        Assert.Equal(HttpStatusCode.OK, scalar.StatusCode);
    }

    [Fact]
    public async Task System_info_works_without_login_and_reports_the_system_user()
    {
        using var client = factory.CreateClient();
        var json = JsonDocument.Parse(await client.GetStringAsync("/api/system/info", Ct)).RootElement;
        Assert.Equal("DCIM", json.GetProperty("name").GetString());
        Assert.Equal("system", json.GetProperty("currentUser").GetString());
        Assert.True(json.GetProperty("settingsCount").GetInt32() >= 7);
    }

    [Fact]
    public async Task Unknown_route_returns_problem_details()
    {
        using var client = factory.CreateClient();
        var response = await client.GetAsync("/api/does-not-exist", Ct);
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
    }

    [Fact]
    public async Task Cors_allows_the_web_dev_server()
    {
        using var client = factory.CreateClient();
        using var request = new HttpRequestMessage(HttpMethod.Get, "/api/ping");
        request.Headers.Add("Origin", "http://localhost:5190");
        var response = await client.SendAsync(request, Ct);
        Assert.Equal("http://localhost:5190", response.Headers.GetValues("Access-Control-Allow-Origin").Single());
    }
}
