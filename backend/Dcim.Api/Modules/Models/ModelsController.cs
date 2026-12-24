using Dcim.Api.Common.Paging;
using Dcim.Api.Common.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Dcim.Api.Modules.Models;

[ApiController]
[Route("api")]
[Tags("Models")]
[Authorize(Policy = Policies.Viewer)]
public class ModelsController(ModelService service, CatalogueService catalogue) : ControllerBase
{
    [HttpGet("makes")]
    public Task<List<MakeDto>> Makes(CancellationToken ct) => service.MakesAsync(ct);

    [HttpPost("makes")]
    [Authorize(Policy = Policies.Admin)]
    public Task<MakeDto> CreateMake(MakeWriteDto dto, CancellationToken ct) => service.CreateMakeAsync(dto, ct);

    /// <summary>Models library. Filter by class, make or text; sort e.g. <c>name</c> or <c>-makeName</c>.</summary>
    [HttpGet("models")]
    public Task<PagedResult<ModelDto>> List([FromQuery(Name = "class")] string? itemClass, [FromQuery] string? search,
        [FromQuery] long? makeId, [FromQuery] int page = 1, [FromQuery] int pageSize = 50, [FromQuery] string? sort = null,
        CancellationToken ct = default) =>
        service.ListAsync(itemClass, search, makeId, new PageRequest(page, pageSize, sort), ct);

    [HttpGet("models/{id:long}")]
    public Task<ModelDto> Get(long id, CancellationToken ct) => service.GetAsync(id, ct);

    /// <summary>With <c>copyFrom</c> the new model also gets the pictures, points and power ports of that one.</summary>
    [HttpPost("models")]
    [Authorize(Policy = Policies.Admin)]
    public async Task<ActionResult<ModelDto>> Create(ModelWriteDto dto, [FromQuery] long? copyFrom, CancellationToken ct)
    {
        var created = await service.CreateAsync(dto, copyFrom, ct);
        return CreatedAtAction(nameof(Get), new { id = created.Id }, created);
    }

    /// <summary>Makes in the catalogue of ready-made models.</summary>
    [HttpGet("models/catalogue/makes")]
    [Authorize(Policy = Policies.Admin)]
    public List<string> CatalogueMakes() => catalogue.Makes();

    /// <summary>Ready-made models by make, name or part number: at most 100, closest first, with the total.</summary>
    [HttpGet("models/catalogue")]
    [Authorize(Policy = Policies.Admin)]
    public Task<CatalogueResultDto> Catalogue([FromQuery] string? make, [FromQuery] string? search, CancellationToken ct) => catalogue.SearchAsync(make, search, ct);

    /// <summary>Adds a model of the catalogue to the library, and its make when that is new.</summary>
    [HttpPost("models/catalogue/import")]
    [Authorize(Policy = Policies.Admin)]
    public async Task<ActionResult<ModelDto>> ImportFromCatalogue(CatalogueImportDto dto, CancellationToken ct)
    {
        var created = await catalogue.ImportAsync(dto, ct);
        return CreatedAtAction(nameof(Get), new { id = created.Id }, created);
    }

    [HttpPut("models/{id:long}")]
    [Authorize(Policy = Policies.Admin)]
    public Task<ModelDto> Update(long id, ModelWriteDto dto, CancellationToken ct) => service.UpdateAsync(id, dto, ct);

    [HttpDelete("models/{id:long}")]
    [Authorize(Policy = Policies.Admin)]
    public async Task<IActionResult> Delete(long id, CancellationToken ct)
    {
        await service.DeleteAsync(id, ct);
        return NoContent();
    }

    /// <summary>Upload the front or rear picture (PNG/JPEG, max 2 MB).</summary>
    [HttpPost("models/{id:long}/image")]
    [Authorize(Policy = Policies.Admin)]
    [RequestSizeLimit(3 * 1024 * 1024)]
    public Task<ModelDto> UploadImage(long id, [FromQuery] string face, IFormFile file, CancellationToken ct) =>
        service.SetImageAsync(id, face, file, ct);

    [HttpDelete("models/{id:long}/image")]
    [Authorize(Policy = Policies.Admin)]
    public Task<ModelDto> DeleteImage(long id, [FromQuery] string face, CancellationToken ct) => service.RemoveImageAsync(id, face, ct);

    [HttpGet("models/{id:long}/image")]
    public async Task<IActionResult> Image(long id, [FromQuery] string face = "front", CancellationToken ct = default)
    {
        var (stream, type) = await service.GetImageAsync(id, face, ct);
        return File(stream, type);
    }

    [HttpGet("models/{id:long}/point-templates")]
    public Task<List<PointTemplateDto>> PointTemplates(long id, CancellationToken ct) => service.PointTemplatesAsync(id, ct);

    /// <summary>Replaces the model's monitoring point templates.</summary>
    [HttpPut("models/{id:long}/point-templates")]
    [Authorize(Policy = Policies.Admin)]
    public Task<List<PointTemplateDto>> SetPointTemplates(long id, List<PointTemplateDto> list, CancellationToken ct) =>
        service.SetPointTemplatesAsync(id, list, ct);

    [HttpGet("models/{id:long}/power-port-templates")]
    public Task<List<PowerPortTemplateDto>> PowerPortTemplates(long id, CancellationToken ct) => service.PowerPortTemplatesAsync(id, ct);

    /// <summary>Replaces the model's power inlets/outlets template.</summary>
    [HttpPut("models/{id:long}/power-port-templates")]
    [Authorize(Policy = Policies.Admin)]
    public Task<List<PowerPortTemplateDto>> SetPowerPortTemplates(long id, List<PowerPortTemplateDto> list, CancellationToken ct) =>
        service.SetPowerPortTemplatesAsync(id, list, ct);
}
