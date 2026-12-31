using Dcim.Api.Common.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Dcim.Api.Modules.FloorPlans;

[ApiController]
[Route("api")]
[Tags("Floor plans")]
[Authorize(Policy = Policies.Viewer)]
public class FloorPlansController(FloorPlanService service, SceneService scene, FloorAreaService areas) : ControllerBase
{
    /// <summary>Room size, tile size, grid labels and background info. 404 if the room has no floor plan yet.</summary>
    [HttpGet("floorplans/{roomId:long}")]
    public Task<FloorPlanDto> Get(long roomId, CancellationToken ct) => service.GetAsync(roomId, ct);

    /// <summary>Create or change the floor plan (length, width, tile, origin corner, calibration, background opacity).</summary>
    [HttpPut("floorplans/{roomId:long}")]
    [Authorize(Policy = Policies.Admin)]
    public Task<FloorPlanDto> Put(long roomId, FloorPlanWriteDto dto, CancellationToken ct) => service.PutAsync(roomId, dto, ct);

    /// <summary>Everything the 2D/3D views draw: grid, background, placed objects with live values, rack capacity, sensors and alarm state.</summary>
    [HttpGet("floorplans/{roomId:long}/scene")]
    public Task<SceneDto> Scene(long roomId, CancellationToken ct) => scene.GetAsync(roomId, ct);

    /// <summary>What is mounted in every rack on the plan, for the rack fronts of the 3D view.</summary>
    [HttpGet("floorplans/{roomId:long}/rack-fronts")]
    public Task<List<RackFrontDto>> RackFronts(long roomId, CancellationToken ct) => scene.RackFrontsAsync(roomId, ct);

    /// <summary>The racks on the plan that hold a make or model with the text in its name, with the count per make and model.</summary>
    [HttpGet("floorplans/{roomId:long}/find")]
    public Task<List<RackFoundDto>> Find(long roomId, [FromQuery] string? search, CancellationToken ct) => scene.FindAsync(roomId, search, ct);

    /// <summary>Racks and floor equipment in this room that are not on the plan yet.</summary>
    [HttpGet("floorplans/{roomId:long}/unplaced")]
    public Task<List<UnplacedItemDto>> Unplaced(long roomId, CancellationToken ct) => service.UnplacedAsync(roomId, ct);

    /// <summary>Place an existing asset (<c>itemId</c>) or create and place a new one (<c>newItem</c>). Overlaps are refused with 409.</summary>
    [HttpPost("floorplans/{roomId:long}/placements")]
    [Authorize(Policy = Policies.Editor)]
    public async Task<ActionResult<PlacementDto>> Place(long roomId, PlacementWriteDto dto, CancellationToken ct)
    {
        var result = await service.PlaceAsync(roomId, dto, ct);
        return result.Created ? StatusCode(StatusCodes.Status201Created, result) : Ok(result);
    }

    /// <summary>Move and/or rotate an object on the plan.</summary>
    [HttpPatch("floorplans/{roomId:long}/placements/{itemId:long}")]
    [Authorize(Policy = Policies.Editor)]
    public Task<PlacementDto> Move(long roomId, long itemId, PlacementPatchDto dto, CancellationToken ct) => service.MoveAsync(roomId, itemId, dto, ct);

    /// <summary>Set the own size of an object on the plan; an empty part follows the model.</summary>
    [HttpPut("floorplans/{roomId:long}/placements/{itemId:long}/size")]
    [Authorize(Policy = Policies.Editor)]
    public Task<PlacementDto> Resize(long roomId, long itemId, SizeDto dto, CancellationToken ct) => service.ResizeAsync(roomId, itemId, dto, ct);

    /// <summary>Remove an object from the plan. The asset is kept and goes back to the unplaced list.</summary>
    [HttpDelete("floorplans/{roomId:long}/placements/{itemId:long}")]
    [Authorize(Policy = Policies.Editor)]
    public async Task<IActionResult> Remove(long roomId, long itemId, CancellationToken ct)
    {
        await service.RemoveAsync(roomId, itemId, ct);
        return NoContent();
    }

    /// <summary>Add and remove floor vents. Returns every vent on the plan.</summary>
    [HttpPatch("floorplans/{roomId:long}/vents")]
    [Authorize(Policy = Policies.Editor)]
    public Task<List<TileDto>> Vents(long roomId, VentsPatchDto dto, CancellationToken ct) => service.PatchVentsAsync(roomId, dto, ct);

    /// <summary>Add an area (walls, a fence or only a name) with its doors.</summary>
    [HttpPost("floorplans/{roomId:long}/areas")]
    [Authorize(Policy = Policies.Editor)]
    public async Task<ActionResult<SceneAreaDto>> AddArea(long roomId, AreaWriteDto dto, CancellationToken ct) =>
        StatusCode(StatusCodes.Status201Created, await areas.CreateAsync(roomId, dto, ct));

    /// <summary>Change an area and its doors. Doors that are left out are removed.</summary>
    [HttpPut("floorplans/{roomId:long}/areas/{areaId:long}")]
    [Authorize(Policy = Policies.Editor)]
    public Task<SceneAreaDto> ChangeArea(long roomId, long areaId, AreaWriteDto dto, CancellationToken ct) => areas.UpdateAsync(roomId, areaId, dto, ct);

    /// <summary>Remove an area with its walls and doors. What stands in it stays.</summary>
    [HttpDelete("floorplans/{roomId:long}/areas/{areaId:long}")]
    [Authorize(Policy = Policies.Editor)]
    public async Task<IActionResult> RemoveArea(long roomId, long areaId, CancellationToken ct)
    {
        await areas.DeleteAsync(roomId, areaId, ct);
        return NoContent();
    }

    /// <summary>Place, move or (with null column/row) remove an item in its own room.</summary>
    [HttpPut("items/{id:long}/placement")]
    [Authorize(Policy = Policies.Editor)]
    public async Task<IActionResult> ItemPlacement(long id, ItemPlacementDto dto, CancellationToken ct)
    {
        var result = await service.SetItemPlacementAsync(id, dto, ct);
        return result is null ? NoContent() : Ok(result);
    }

    /// <summary>
    /// Upload the room drawing (≤ 50 MB): PNG/JPG; PDF together with <c>png</c> = the browser-rendered first page;
    /// DXF (converted to SVG); DWG (stored, cannot be shown).
    /// </summary>
    [HttpPost("floorplans/{roomId:long}/background")]
    [Authorize(Policy = Policies.Admin)]
    [RequestSizeLimit(110 * 1024 * 1024)]
    [RequestFormLimits(MultipartBodyLengthLimit = 110 * 1024 * 1024)]
    public Task<FloorPlanDto> UploadBackground(long roomId, IFormFile file, IFormFile? png, CancellationToken ct) =>
        service.UploadBackgroundAsync(roomId, file, png, ct);

    /// <summary>The background as the browser shows it (PNG, JPG or SVG); <c>original=true</c> downloads the uploaded file.</summary>
    [HttpGet("floorplans/{roomId:long}/background")]
    public async Task<IActionResult> Background(long roomId, [FromQuery] bool original = false, CancellationToken ct = default)
    {
        var (stream, type, name) = await service.OpenBackgroundAsync(roomId, original, ct);
        return original ? File(stream, type, name) : File(stream, type);
    }

    [HttpDelete("floorplans/{roomId:long}/background")]
    [Authorize(Policy = Policies.Admin)]
    public async Task<IActionResult> DeleteBackground(long roomId, CancellationToken ct)
    {
        await service.DeleteBackgroundAsync(roomId, ct);
        return NoContent();
    }
}
