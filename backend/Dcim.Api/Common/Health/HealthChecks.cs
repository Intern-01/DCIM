using System.Text.Json;
using Dcim.Api.Database;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using Npgsql;

namespace Dcim.Api.Common.Health;

public sealed class PostgresHealthCheck(DcimDbContext db) : IHealthCheck
{
    public async Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken ct = default)
    {
        try
        {
            return await db.Database.CanConnectAsync(ct)
                ? HealthCheckResult.Healthy("PostgreSQL reachable")
                : HealthCheckResult.Unhealthy("PostgreSQL not reachable");
        }
        catch (Exception ex) { return HealthCheckResult.Unhealthy("PostgreSQL error", ex); }
    }
}

public sealed class QuestDbHealthCheck(IConfiguration config) : IHealthCheck
{
    public async Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken ct = default)
    {
        var cs = config.GetConnectionString("QuestDbPg");
        if (string.IsNullOrWhiteSpace(cs)) return HealthCheckResult.Unhealthy("ConnectionStrings:QuestDbPg is not set");
        try
        {
            await using var conn = new NpgsqlConnection(cs);
            await conn.OpenAsync(ct);
            await using var cmd = new NpgsqlCommand("SELECT 1", conn);
            await cmd.ExecuteScalarAsync(ct);
            return HealthCheckResult.Healthy("QuestDB reachable");
        }
        catch (Exception ex) { return HealthCheckResult.Unhealthy("QuestDB error", ex); }
    }
}

public static class HealthResponse
{
    /// <summary>{ status, checks: [{ name, status, description, error }], durationMs }</summary>
    public static Task WriteAsync(HttpContext http, HealthReport report)
    {
        http.Response.ContentType = "application/json";
        var body = new
        {
            status = report.Status.ToString(),
            durationMs = (int)report.TotalDuration.TotalMilliseconds,
            checks = report.Entries.Select(e => new
            {
                name = e.Key,
                status = e.Value.Status.ToString(),
                description = e.Value.Description,
                error = e.Value.Exception?.Message,
            }),
        };
        return http.Response.WriteAsync(JsonSerializer.Serialize(body, JsonSerializerOptions.Web));
    }
}
