using Dcim.Api.Common.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Dcim.Api.Modules.Collection;

[ApiController]
[Route("api")]
[Tags("Collection")]
[Authorize(Policy = Policies.Viewer)]
public class DevicesController(DeviceService service) : ControllerBase
{
    /// <summary>Device connections. Filter by item, protocol (snmp|modbus|bacnet) or status (unknown|online|offline).</summary>
    [HttpGet("devices")]
    public Task<List<DeviceDto>> List([FromQuery] long? itemId, [FromQuery] string? protocol, [FromQuery] string? status, CancellationToken ct) =>
        service.ListAsync(itemId, protocol, status, ct);

    [HttpGet("devices/{id:long}")]
    public Task<DeviceDto> Get(long id, CancellationToken ct) => service.GetAsync(id, ct);

    [HttpPost("devices")]
    [Authorize(Policy = Policies.Admin)]
    public async Task<ActionResult<DeviceDto>> Create(DeviceWriteDto dto, CancellationToken ct)
    {
        var created = await service.CreateAsync(dto, ct);
        return CreatedAtAction(nameof(Get), new { id = created.Id }, created);
    }

    [HttpPut("devices/{id:long}")]
    [Authorize(Policy = Policies.Admin)]
    public Task<DeviceDto> Update(long id, DeviceWriteDto dto, CancellationToken ct) => service.UpdateAsync(id, dto, ct);

    [HttpDelete("devices/{id:long}")]
    [Authorize(Policy = Policies.Admin)]
    public async Task<IActionResult> Delete(long id, CancellationToken ct)
    {
        await service.DeleteAsync(id, ct);
        return NoContent();
    }

    /// <summary>Reads every enabled point once and returns the values or errors. Nothing is stored.</summary>
    [HttpPost("devices/{id:long}/test")]
    [Authorize(Policy = Policies.Admin)]
    public Task<DeviceTestDto> Test(long id, CancellationToken ct) => service.TestAsync(id, ct);

    /// <summary>Creates points from the item's model templates; <c>index</c> fills {n} in template addresses.</summary>
    [HttpPost("devices/{id:long}/apply-template")]
    [Authorize(Policy = Policies.Admin)]
    public Task<ApplyTemplateResultDto> ApplyTemplate(long id, [FromQuery] int? index, CancellationToken ct) =>
        service.ApplyTemplateAsync(id, index, ct);

    [HttpGet("points")]
    public Task<List<PointDto>> Points([FromQuery] long? deviceId, [FromQuery] long? itemId, [FromQuery] string? role, CancellationToken ct) =>
        service.PointsAsync(deviceId, itemId, role, ct);

    [HttpGet("points/{id:long}")]
    public Task<PointDto> GetPoint(long id, CancellationToken ct) => service.GetPointAsync(id, ct);

    [HttpPost("points")]
    [Authorize(Policy = Policies.Admin)]
    public async Task<ActionResult<PointDto>> CreatePoint(PointWriteDto dto, CancellationToken ct)
    {
        var created = await service.CreatePointAsync(dto, ct);
        return CreatedAtAction(nameof(GetPoint), new { id = created.Id }, created);
    }

    [HttpPut("points/{id:long}")]
    [Authorize(Policy = Policies.Admin)]
    public Task<PointDto> UpdatePoint(long id, PointWriteDto dto, CancellationToken ct) => service.UpdatePointAsync(id, dto, ct);

    [HttpDelete("points/{id:long}")]
    [Authorize(Policy = Policies.Admin)]
    public async Task<IActionResult> DeletePoint(long id, CancellationToken ct)
    {
        await service.DeletePointAsync(id, ct);
        return NoContent();
    }
}
