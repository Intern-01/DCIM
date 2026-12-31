using Dcim.Api.Common.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Dcim.Api.Modules.Power;

[ApiController]
[Route("api/power")]
[Tags("Power")]
[Authorize(Policy = Policies.Viewer)]
public class PowerController(PowerService service, RackFeedService racks) : ControllerBase
{
    /// <summary>Links where the item is the source or the load; without itemId every link (optionally in a location).</summary>
    [HttpGet("links")]
    public Task<List<PowerLinkDto>> Links([FromQuery] long? itemId, [FromQuery] long? locationId, CancellationToken ct) =>
        service.LinksAsync(itemId, locationId, ct);

    /// <summary>Source outlet → load inlet. Rejects self-links, loops, sources that cannot feed, ports of another item and ports already in use.</summary>
    [HttpPost("links")]
    [Authorize(Policy = Policies.Editor)]
    public async Task<ActionResult<PowerLinkDto>> Create(PowerLinkWriteDto dto, CancellationToken ct)
    {
        var link = await service.CreateLinkAsync(dto, ct);
        return CreatedAtAction(nameof(Links), new { itemId = link.LoadItemId }, link);
    }

    [HttpPut("links/{id:long}")]
    [Authorize(Policy = Policies.Editor)]
    public Task<PowerLinkDto> Update(long id, PowerLinkWriteDto dto, CancellationToken ct) => service.UpdateLinkAsync(id, dto, ct);

    [HttpDelete("links/{id:long}")]
    [Authorize(Policy = Policies.Editor)]
    public async Task<IActionResult> Delete(long id, CancellationToken ct)
    {
        await service.DeleteLinkAsync(id, ct);
        return NoContent();
    }

    /// <summary>The item's power ports and what each is plugged into.</summary>
    [HttpGet("ports")]
    public Task<List<PowerPortUseDto>> Ports([FromQuery] long itemId, CancellationToken ct) => service.PortsAsync(itemId, ct);

    /// <summary>Generators, UPSs, floor PDUs and rack PDUs with their free outlets.</summary>
    [HttpGet("sources")]
    public Task<List<PowerSourceDto>> Sources([FromQuery] long? locationId, [FromQuery] string? search, CancellationToken ct) =>
        service.SourcesAsync(locationId, search, ct);

    /// <summary>Every path from the item up to the top of the chain.</summary>
    [HttpGet("trace/{itemId:long}")]
    public Task<TraceDto> Trace(long itemId, CancellationToken ct) => service.TraceAsync(itemId, ct);

    /// <summary>Items and racks fed by the item, and which of them lose power if it fails.</summary>
    [HttpGet("downstream/{itemId:long}")]
    public Task<DownstreamDto> Downstream(long itemId, CancellationToken ct) => service.DownstreamAsync(itemId, ct);

    /// <summary>Generators, UPSs, floor PDUs and racks on the way of the power to the item and on from it, with the runs between them.</summary>
    [HttpGet("path/{itemId:long}")]
    public Task<PowerPathDto> Path(long itemId, CancellationToken ct) => racks.PathAsync(itemId, ct);

    /// <summary>A and B on the same UPS, racks with one feed or none, rack PDUs with no upstream link, devices that are not plugged in.</summary>
    [HttpGet("warnings")]
    public Task<List<PowerWarningDto>> Warnings([FromQuery] long? locationId, CancellationToken ct) => service.WarningsAsync(locationId, ct);

    /// <summary>Generators, UPSs and floor PDUs in tree order, with their load now and when the other feed is off.</summary>
    [HttpGet("chain")]
    public Task<List<PowerChainNodeDto>> Chain([FromQuery] long? locationId, CancellationToken ct) => racks.ChainAsync(locationId, ct);

    /// <summary>Every rack with what feeds it on A and B.</summary>
    [HttpGet("racks")]
    public Task<List<RackFeedsDto>> Racks([FromQuery] long? locationId, CancellationToken ct) => racks.RacksAsync(locationId, ct);

    /// <summary>Both feeds of a rack and where each of its devices is plugged in.</summary>
    [HttpGet("racks/{rackId:long}")]
    public Task<RackPowerDto> Rack(long rackId, CancellationToken ct) => racks.RackAsync(rackId, ct);

    /// <summary>Changes the feeds and the outlets of one rack in one go.</summary>
    [HttpPut("racks/{rackId:long}")]
    [Authorize(Policy = Policies.Editor)]
    public Task<RackPowerDto> SaveRack(long rackId, SaveRackDto dto, CancellationToken ct) => racks.SaveRackAsync(rackId, dto, ct);

}
