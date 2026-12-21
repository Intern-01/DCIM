using Dcim.Api.Common.Security;
using Dcim.Api.Modules.Assets;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Dcim.Api.Modules.Reports;

/// <summary>
/// Report downloads (plan §4, M21). The asset report is the items export under its report name; trend export is
/// <c>/telemetry/export</c>, rack elevation print is a browser print page, alarm export comes with phase 14.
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

    private async Task<IActionResult> Assets(string format, ItemFilter filter, CancellationToken ct)
    {
        var (bytes, type, name) = await importExport.ExportAsync(filter, format, ct);
        return File(bytes, type, name);
    }
}
