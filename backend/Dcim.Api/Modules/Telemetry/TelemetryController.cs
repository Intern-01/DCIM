using Dcim.Api.Common.Errors;
using Dcim.Api.Common.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Dcim.Api.Modules.Telemetry;

[ApiController]
[Route("api/telemetry")]
[Tags("Telemetry")]
[Authorize(Policy = Policies.Viewer)]
public class TelemetryController(TelemetryService service) : ControllerBase
{
    /// <summary>Latest point values (from memory) with rack kW / inlet and room environment. <c>itemIds</c> is a comma list.</summary>
    [HttpGet("latest")]
    public Task<LatestDto> Latest([FromQuery] long? locationId, [FromQuery] string? itemIds, CancellationToken ct) =>
        service.LatestAsync(locationId, Ids(itemIds, "itemIds"), ct);

    /// <summary>avg/min/max per bucket; default range is the last hour. <c>pointIds</c> is a comma list (max 20).</summary>
    [HttpGet("trend")]
    public Task<TrendDto> Trend([FromQuery] string? pointIds, [FromQuery] DateTime? from, [FromQuery] DateTime? to,
        [FromQuery] string? bucket, CancellationToken ct) =>
        service.TrendAsync(Ids(pointIds, "pointIds"), from, to, bucket, ct);

    /// <summary>Raw stored values as CSV; default range is the last hour. <c>pointIds</c> is a comma list (max 100).</summary>
    [HttpGet("export")]
    public async Task Export([FromQuery] string? pointIds, [FromQuery] DateTime? from, [FromQuery] DateTime? to, CancellationToken ct)
    {
        var ids = Ids(pointIds, "pointIds");
        Response.ContentType = "text/csv; charset=utf-8";
        Response.Headers.ContentDisposition = $"attachment; filename=\"telemetry-{DateTime.UtcNow:yyyyMMdd-HHmm}.csv\"";
        await service.ExportCsvAsync(ids, from, to, Response.Body, ct);
    }

    private static List<long> Ids(string? csv, string field)
    {
        if (string.IsNullOrWhiteSpace(csv)) return [];
        var ids = new List<long>();
        foreach (var part in csv.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            if (!long.TryParse(part, out var id) || id <= 0) throw ApiException.Invalid(field, $"'{part}' is not an id.");
            ids.Add(id);
        }
        return ids;
    }
}
