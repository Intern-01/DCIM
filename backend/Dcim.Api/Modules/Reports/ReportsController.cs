using Dcim.Api.Common.Security;
using Dcim.Api.Modules.Alarms;
using Dcim.Api.Modules.Assets;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Dcim.Api.Modules.Reports;

/// <summary>
/// Report downloads (plan §4, M21). The asset report is the items export under its report name; trend export is
/// <c>/telemetry/export</c>, rack elevation print is a browser print page.
/// </summary>
[ApiController]
[Route("api/reports")]
[Tags("Reports")]
[Authorize(Policy = Policies.Viewer)]
public class ReportsController(ImportExportService importExport) : ControllerBase
{
    /// <summary>Items with the same filters as the items list, as Excel.</summary>
    [HttpGet("assets.xlsx")]
    public Task<IActionResult> AssetsXlsx([FromQuery] string? search, [FromQuery(Name = "class")] string? itemClass, [FromQuery] string? status,
        [FromQuery] long? locationId, [FromQuery] long? cabinetId, CancellationToken ct) =>
        Assets("xlsx", new ItemFilter(search, itemClass, status, locationId, cabinetId), ct);

    /// <summary>Items with the same filters as the items list, as CSV.</summary>
    [HttpGet("assets.csv")]
    public Task<IActionResult> AssetsCsv([FromQuery] string? search, [FromQuery(Name = "class")] string? itemClass, [FromQuery] string? status,
        [FromQuery] long? locationId, [FromQuery] long? cabinetId, CancellationToken ct) =>
        Assets("csv", new ItemFilter(search, itemClass, status, locationId, cabinetId), ct);

    /// <summary>Alarm history with the same filters as <c>/alarms/history</c>, as CSV (UTC times).</summary>
    [HttpGet("alarms.csv")]
    public async Task AlarmsCsv([FromQuery] long? locationId, [FromQuery] DateTime? from, [FromQuery] DateTime? to, [FromQuery] string? severity,
        [FromQuery] string? kind, [FromQuery] string? state, [FromQuery] string? search, [FromServices] AlarmService alarms,
        [FromServices] TimeProvider clock, CancellationToken ct)
    {
        Response.ContentType = "text/csv; charset=utf-8";
        Response.Headers.ContentDisposition = $"attachment; filename=\"dcim-alarms-{clock.GetUtcNow():yyyyMMdd-HHmmss}.csv\"";
        await alarms.ExportCsvAsync(new AlarmFilter(locationId, from, to, severity, kind, state, search), Response.Body, ct);
    }

    private async Task<IActionResult> Assets(string format, ItemFilter filter, CancellationToken ct)
    {
        var (bytes, type, name) = await importExport.ExportAsync(filter, format, ct);
        return File(bytes, type, name);
    }
}
