using Dcim.Api.Common.Errors;
using Dcim.Api.Common.Paging;
using Dcim.Api.Common.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Dcim.Api.Modules.Assets;

[ApiController]
[Route("api")]
[Tags("Assets")]
[Authorize(Policy = Policies.Viewer)]
public class ItemsController(ItemService service, AttachmentService attachments, ImportExportService importExport) : ControllerBase
{
    /// <summary>Assets list. <c>locationId</c> includes everything below that location. Sort by any column, e.g. <c>-updatedAt</c>.</summary>
    [HttpGet("items")]
    public Task<PagedResult<ItemListDto>> List([FromQuery] string? search, [FromQuery(Name = "class")] string? itemClass,
        [FromQuery] string? status, [FromQuery] long? locationId, [FromQuery] long? cabinetId,
        [FromQuery] int page = 1, [FromQuery] int pageSize = 50, [FromQuery] string? sort = null, CancellationToken ct = default) =>
        service.ListAsync(new ItemFilter(search, itemClass, status, locationId, cabinetId), new PageRequest(page, pageSize, sort), ct);

    /// <summary>The same filters without paging: every match (at most 5,000) with its row and cabinet, ordered by location.</summary>
    [HttpGet("items/by-location")]
    public Task<PlacedItemsDto> ByLocation([FromQuery] string? search, [FromQuery(Name = "class")] string? itemClass,
        [FromQuery] string? status, [FromQuery] long? locationId, CancellationToken ct = default) =>
        service.PlacedAsync(new ItemFilter(search, itemClass, status, locationId, null), ct);

    [HttpGet("items/{id:long}")]
    public Task<ItemDto> Get(long id, CancellationToken ct) => service.GetAsync(id, ct);

    [HttpPost("items")]
    [Authorize(Policy = Policies.Editor)]
    public async Task<ActionResult<ItemDto>> Create(ItemWriteDto dto, CancellationToken ct)
    {
        var created = await service.CreateAsync(dto, ct);
        return CreatedAtAction(nameof(Get), new { id = created.Id }, created);
    }

    [HttpPut("items/{id:long}")]
    [Authorize(Policy = Policies.Editor)]
    public Task<ItemDto> Update(long id, ItemWriteDto dto, CancellationToken ct) => service.UpdateAsync(id, dto, ct);

    /// <summary>Installed items must be archived first; cabinets must be empty.</summary>
    [HttpDelete("items/{id:long}")]
    [Authorize(Policy = Policies.Editor)]
    public async Task<IActionResult> Delete(long id, CancellationToken ct)
    {
        await service.DeleteAsync(id, ct);
        return NoContent();
    }

    /// <summary>Mount, move or unmount (cabinetId null) an item. Rejects overlaps, items that do not fit and reserved U.</summary>
    [HttpPut("items/{id:long}/rack-position")]
    [Authorize(Policy = Policies.Editor)]
    public Task<ItemDto> RackPosition(long id, RackPositionDto dto, CancellationToken ct) => service.SetRackPositionAsync(id, dto, ct);

    [HttpPost("items/{id:long}/clone")]
    [Authorize(Policy = Policies.Editor)]
    public Task<List<ItemDto>> Clone(long id, CloneDto dto, CancellationToken ct) => service.CloneAsync(id, dto, ct);

    [HttpPatch("items/bulk")]
    [Authorize(Policy = Policies.Editor)]
    public Task<BulkResultDto> Bulk(BulkPatchDto dto, CancellationToken ct) => service.BulkPatchAsync(dto, ct);

    [HttpGet("items/{id:long}/history")]
    public Task<PagedResult<HistoryEntryDto>> History(long id, [FromQuery] int page = 1, [FromQuery] int pageSize = 50, CancellationToken ct = default) =>
        service.HistoryAsync(id, new PageRequest(page, pageSize), ct);

    // ---- import / export ----
    [HttpGet("items/import-template")]
    public async Task<IActionResult> ImportTemplate(CancellationToken ct) =>
        File(await importExport.TemplateAsync(ct), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "dcim-import-template.xlsx");

    /// <summary>Import .xlsx (template) or .csv. <c>dryRun=true</c> checks every row and saves nothing; a real run saves all rows or none.</summary>
    [HttpPost("items/import")]
    [Authorize(Policy = Policies.Editor)]
    [RequestSizeLimit(20 * 1024 * 1024)]
    public async Task<ImportResultDto> Import(IFormFile file, [FromQuery] bool dryRun = true, CancellationToken ct = default)
    {
        var ext = Path.GetExtension(file.FileName).ToLowerInvariant();
        if (ext is not (".xlsx" or ".csv")) throw ApiException.Invalid("file", "Upload an .xlsx or .csv file.");
        await using var stream = file.OpenReadStream();
        return await importExport.ImportAsync(stream, file.FileName, dryRun, ct);
    }

    [HttpGet("items/export")]
    public async Task<IActionResult> Export([FromQuery] string format = "xlsx", [FromQuery] string? search = null,
        [FromQuery(Name = "class")] string? itemClass = null, [FromQuery] string? status = null, [FromQuery] long? locationId = null,
        [FromQuery] long? cabinetId = null, CancellationToken ct = default)
    {
        if (format is not ("xlsx" or "csv")) throw ApiException.Invalid("format", "Format must be xlsx or csv.");
        var (bytes, type, name) = await importExport.ExportAsync(new ItemFilter(search, itemClass, status, locationId, cabinetId), format, ct);
        return File(bytes, type, name);
    }

    // ---- attachments ----
    [HttpGet("items/{id:long}/attachments")]
    public Task<List<AttachmentDto>> Attachments(long id, CancellationToken ct) => attachments.ListAsync(id, ct);

    /// <summary>Attach a file (≤ 20 MB). Kind: photo, datasheet, manual, warranty, other.</summary>
    [HttpPost("items/{id:long}/attachments")]
    [Authorize(Policy = Policies.Editor)]
    [RequestSizeLimit(21 * 1024 * 1024)]
    public Task<AttachmentDto> Attach(long id, IFormFile file, [FromForm] string kind = "other", [FromForm] string? description = null,
        CancellationToken ct = default) => attachments.UploadAsync(id, file, kind, description, ct);

    [HttpGet("attachments/{id:long}")]
    public async Task<IActionResult> Download(long id, CancellationToken ct)
    {
        var (stream, type, name) = await attachments.OpenAsync(id, ct);
        return File(stream, type, name);
    }

    [HttpDelete("attachments/{id:long}")]
    [Authorize(Policy = Policies.Editor)]
    public async Task<IActionResult> DeleteAttachment(long id, CancellationToken ct)
    {
        await attachments.DeleteAsync(id, ct);
        return NoContent();
    }
}
