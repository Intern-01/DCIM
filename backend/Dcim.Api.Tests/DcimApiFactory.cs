using System.Net.Http.Headers;
using Dcim.Api.Common.Security;
using Dcim.Api.Database;
using Dcim.Api.Database.Entities;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;

namespace Dcim.Api.Tests;

/// <summary>
/// Starts the API in memory against the `dcim_test` database (dev Docker Postgres on 127.0.0.1:5442).
/// The schema is rebuilt from DcimDb_pg.sql once per test run, so tests never depend on leftovers.
/// </summary>
public sealed class DcimApiFactory : WebApplicationFactory<Program>, IAsyncLifetime
{
    public const string TestConnectionString =
        "Host=127.0.0.1;Port=5442;Database=dcim_test;Username=dcim;Password=dcim-dev;Include Error Detail=true";

    public string StorageRoot { get; } = Path.Combine(Path.GetTempPath(), "dcim-tests", Guid.NewGuid().ToString("N"));

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Development");
        builder.ConfigureAppConfiguration(c => c.AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["ConnectionStrings:Dcim"] = TestConnectionString,
            ["Storage:Root"] = StorageRoot,
            ["Collection:Enabled"] = "false",   // tests poll on demand through PollingService.PollDeviceAsync
            ["Telemetry:Table"] = "point_values_test",
        }));
    }

    public async ValueTask InitializeAsync()
    {
        var script = await File.ReadAllTextAsync(Path.Combine(AppContext.BaseDirectory, "Database", "DcimDb_pg.sql"));
        await using var conn = new NpgsqlConnection(TestConnectionString);
        await conn.OpenAsync();
        await using (var drop = new NpgsqlCommand("DROP SCHEMA public CASCADE; CREATE SCHEMA public;", conn))
            await drop.ExecuteNonQueryAsync();
        await using var create = new NpgsqlCommand(script, conn);
        await create.ExecuteNonQueryAsync();
    }

    public new async ValueTask DisposeAsync()
    {
        await base.DisposeAsync();
        try { Directory.Delete(StorageRoot, recursive: true); } catch (IOException) { } catch (UnauthorizedAccessException) { }
    }

    /// <summary>
    /// Every client signs in as the seeded <c>admin</c> (its first-sign-in password change is skipped for tests);
    /// <see cref="ClientAs"/> gives a client for another role.
    /// </summary>
    protected override void ConfigureClient(HttpClient client)
    {
        base.ConfigureClient(client);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", TokenFor("admin"));
    }

    /// <summary>A bearer token for an existing user, without the "must change password" claim.</summary>
    public string TokenFor(string username)
    {
        using var scope = Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<DcimDbContext>();
        var user = db.Users.AsNoTracking().Single(u => u.Username == username);
        user.MustChangePassword = false;
        return scope.ServiceProvider.GetRequiredService<TokenService>().Issue(user, TimeSpan.FromHours(1)).Token;
    }

    /// <summary>A client without a token.</summary>
    public HttpClient AnonymousClient()
    {
        var client = CreateClient();
        client.DefaultRequestHeaders.Authorization = null;
        return client;
    }

    /// <summary>A client signed in as a new user with this role (and location scope, if given).</summary>
    public HttpClient ClientAs(string role, params long[] scopeLocationIds)
    {
        var username = $"{role}-{Guid.NewGuid().ToString("N")[..8]}";
        using (var scope = Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<DcimDbContext>();
            var user = new User { Username = username, Role = role, PasswordHash = "x" };
            db.Users.Add(user);
            db.SaveChanges();
            foreach (var id in scopeLocationIds) db.UserLocationScopes.Add(new UserLocationScope { UserId = user.Id, LocationId = id });
            db.SaveChanges();
        }
        var client = CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", TokenFor(username));
        return client;
    }

    /// <summary>A DbContext from the app's own container (with the audit interceptor).</summary>
    public (IServiceScope Scope, DcimDbContext Db) NewDb()
    {
        var scope = Services.CreateScope();
        return (scope, scope.ServiceProvider.GetRequiredService<DcimDbContext>());
    }
}

[CollectionDefinition(Name)]
public sealed class ApiCollection : ICollectionFixture<DcimApiFactory>
{
    public const string Name = "api";
}
