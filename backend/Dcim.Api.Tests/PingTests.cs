using System.Net;
using Microsoft.AspNetCore.Mvc.Testing;

namespace Dcim.Api.Tests;

public class PingTests(WebApplicationFactory<Program> factory) : IClassFixture<WebApplicationFactory<Program>>
{
    [Fact]
    public async Task Ping_returns_ok()
    {
        using var client = factory.CreateClient();
        var response = await client.GetAsync("/api/ping", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }
}
