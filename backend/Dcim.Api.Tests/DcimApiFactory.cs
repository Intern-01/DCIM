using Dcim.Api.Database;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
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
