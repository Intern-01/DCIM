using Dcim.Api.Common.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Dcim.Api.Modules.Locations;

[ApiController]
[Route("api")]
[Tags("Locations")]
[Authorize(Policy = Policies.Viewer)]
public class LocationsController(LocationService service) : ControllerBase
{
    /// <summary>Site › building › floor › room tree with item counts.</summary>
    [HttpGet("locations/tree")]
    public Task<List<LocationTreeNode>> Tree(CancellationToken ct) => service.TreeAsync(ct);

    [HttpGet("locations")]
    public Task<List<LocationDto>> List([FromQuery] long? parentId, [FromQuery] string? level, [FromQuery] string? search, CancellationToken ct) =>
        service.ListAsync(parentId, level, search, ct);

    [HttpGet("locations/{id:long}")]
    public Task<LocationDto> Get(long id, CancellationToken ct) => service.GetAsync(id, ct);

    [HttpPost("locations")]
    [Authorize(Policy = Policies.Admin)]
    public async Task<ActionResult<LocationDto>> Create(LocationWriteDto dto, CancellationToken ct)
    {
        var created = await service.CreateAsync(dto, ct);
        return CreatedAtAction(nameof(Get), new { id = created.Id }, created);
    }

    [HttpPut("locations/{id:long}")]
    [Authorize(Policy = Policies.Admin)]
    public Task<LocationDto> Update(long id, LocationWriteDto dto, CancellationToken ct) => service.UpdateAsync(id, dto, ct);

    [HttpDelete("locations/{id:long}")]
    [Authorize(Policy = Policies.Admin)]
    public async Task<IActionResult> Delete(long id, CancellationToken ct)
    {
        await service.DeleteAsync(id, ct);
        return NoContent();
    }

    [HttpGet("locations/{roomId:long}/rows")]
    public Task<List<RowDto>> Rows(long roomId, CancellationToken ct) => service.RowsAsync(roomId, ct);

    [HttpPost("locations/{roomId:long}/rows")]
    [Authorize(Policy = Policies.Admin)]
    public Task<RowDto> CreateRow(long roomId, RowWriteDto dto, CancellationToken ct) => service.CreateRowAsync(roomId, dto, ct);

    [HttpPut("rows/{id:long}")]
    [Authorize(Policy = Policies.Admin)]
    public Task<RowDto> UpdateRow(long id, RowWriteDto dto, CancellationToken ct) => service.UpdateRowAsync(id, dto, ct);

    [HttpDelete("rows/{id:long}")]
    [Authorize(Policy = Policies.Admin)]
    public async Task<IActionResult> DeleteRow(long id, CancellationToken ct)
    {
        await service.DeleteRowAsync(id, ct);
        return NoContent();
    }
}
