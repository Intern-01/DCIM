using Dcim.Api.Common.Errors;
using Dcim.Api.Common.Files;
using Dcim.Api.Common.Paging;
using Dcim.Api.Database;
using Dcim.Api.Database.Entities;
using Dcim.Api.Modules.FloorPlans;
using Dcim.Api.Modules.Racks;
using FluentValidation;
using Microsoft.EntityFrameworkCore;

namespace Dcim.Api.Modules.Models;

public sealed class ModelService(
    DcimDbContext db, IFileStorage files, FloorPlanRules floorRules, RackRules rackRules,
    IValidator<MakeWriteDto> makeValidator, IValidator<ModelWriteDto> modelValidator,
    IValidator<PointTemplateDto> pointValidator, IValidator<PowerPortTemplateDto> portValidator)
{
    public const long MaxImageBytes = 2 * 1024 * 1024;

    // ---- makes ----
    public Task<List<MakeDto>> MakesAsync(CancellationToken ct) =>
        db.Makes.AsNoTracking().OrderBy(m => m.Name)
            .Select(m => new MakeDto(m.Id, m.Name, db.Models.Count(x => x.MakeId == m.Id))).ToListAsync(ct);

    public async Task<MakeDto> CreateMakeAsync(MakeWriteDto dto, CancellationToken ct)
    {
        await makeValidator.EnsureValidAsync(dto, ct);
        var name = dto.Name.Trim();
        if (await db.Makes.AnyAsync(m => m.Name.ToLower() == name.ToLower(), ct)) throw ApiException.Conflict($"Make {name} already exists.");
        var make = new Make { Name = name };
        db.Makes.Add(make);
        await db.SaveChangesAsync(ct);
        return new MakeDto(make.Id, make.Name, 0);
    }

    // ---- models ----
    public async Task<PagedResult<ModelDto>> ListAsync(string? itemClass, string? search, long? makeId, PageRequest page, CancellationToken ct)
    {
        var q = Query();
        if (!string.IsNullOrWhiteSpace(itemClass)) q = q.Where(m => m.ItemClass == itemClass);
        if (makeId is not null) q = q.Where(m => m.MakeId == makeId);
        if (!string.IsNullOrWhiteSpace(search))
            q = q.Where(m => EF.Functions.ILike(m.MakeName + " " + m.Name, $"%{search.Trim()}%") || EF.Functions.ILike(m.PartNumber ?? "", $"%{search.Trim()}%"));
        return await q.ToPagedAsync(page, nameof(ModelDto.Name), ct);
    }

    public async Task<ModelDto> GetAsync(long id, CancellationToken ct) =>
        await Query().FirstOrDefaultAsync(m => m.Id == id, ct) ?? throw ApiException.NotFound("Model", id);

    public async Task<ModelDto> CreateAsync(ModelWriteDto dto, long? copyFrom, CancellationToken ct)
    {
        await ValidateAsync(dto, null, ct);
        var source = copyFrom is null ? null
            : await db.Models.AsNoTracking().FirstOrDefaultAsync(m => m.Id == copyFrom, ct) ?? throw ApiException.NotFound("Model", copyFrom.Value);
        var model = new ItemModel();
        Apply(model, dto);
        // part of the caller's transaction when there is one (import from the catalogue)
        await using var tx = db.Database.CurrentTransaction is null ? await db.Database.BeginTransactionAsync(ct) : null;
        db.Models.Add(model);
        await db.SaveChangesAsync(ct);
        if (source is not null) await CopyPartsAsync(source, model, ct);
        if (tx is not null) await tx.CommitAsync(ct);
        return await GetAsync(model.Id, ct);
    }

    /// <summary>What a model has besides its own fields: pictures (as files of its own), points and power ports.</summary>
    private async Task CopyPartsAsync(ItemModel source, ItemModel copy, CancellationToken ct)
    {
        db.ModelPointTemplates.AddRange((await db.ModelPointTemplates.AsNoTracking().Where(t => t.ModelId == source.Id).OrderBy(t => t.Id).ToListAsync(ct))
            .Select(t => new ModelPointTemplate
            {
                ModelId = copy.Id, Name = t.Name, Role = t.Role, Address = t.Address, DataType = t.DataType, Scale = t.Scale, Offset = t.Offset,
                Unit = t.Unit, DefaultLow = t.DefaultLow, DefaultHigh = t.DefaultHigh, DefaultSeverity = t.DefaultSeverity,
            }));
        db.ModelPowerPortTemplates.AddRange((await db.ModelPowerPortTemplates.AsNoTracking().Where(t => t.ModelId == source.Id).OrderBy(t => t.Id).ToListAsync(ct))
            .Select(p => new ModelPowerPortTemplate { ModelId = copy.Id, Name = p.Name, PortIndex = p.PortIndex, Kind = p.Kind, Connector = p.Connector }));
        copy.FrontImagePath = await CopyImageAsync(source.FrontImagePath, ct);
        copy.RearImagePath = await CopyImageAsync(source.RearImagePath, ct);
        await db.SaveChangesAsync(ct);
    }

    private async Task<string?> CopyImageAsync(string? path, CancellationToken ct)
    {
        if (path is null || !files.Exists(path)) return null;
        await using var stream = files.OpenRead(path);
        return await files.SaveAsync("models", "image" + Path.GetExtension(path), stream, ct);
    }

    public async Task<ModelDto> UpdateAsync(long id, ModelWriteDto dto, CancellationToken ct)
    {
        var model = await db.Models.FirstOrDefaultAsync(m => m.Id == id, ct) ?? throw ApiException.NotFound("Model", id);
        await ValidateAsync(dto, model, ct);
        var size = (model.WidthMm, model.DepthMm);
        var inRack = new RackRules.ModelShape(model.Mounting, model.RuHeight, model.FullDepth);
        Apply(model, dto);
        await rackRules.CheckModelAsync(model, inRack, ct);
        if ((model.WidthMm, model.DepthMm) != size) await floorRules.CheckModelSizeAsync(model, ct);
        await db.SaveChangesAsync(ct);
        return await GetAsync(id, ct);
    }

    public async Task DeleteAsync(long id, CancellationToken ct)
    {
        var model = await db.Models.FirstOrDefaultAsync(m => m.Id == id, ct) ?? throw ApiException.NotFound("Model", id);
        var used = await db.Items.CountAsync(i => i.ModelId == id, ct);
        if (used > 0) throw ApiException.Conflict($"{used} item(s) use this model. Change them to another model first.");
        db.Models.Remove(model);
        await db.SaveChangesAsync(ct);
        foreach (var path in new[] { model.FrontImagePath, model.RearImagePath }.OfType<string>()) files.Delete(path);
    }

    /// <summary>Front or rear picture of the model: PNG or JPEG, at most 2 MB.</summary>
    public async Task<ModelDto> SetImageAsync(long id, string face, IFormFile file, CancellationToken ct)
    {
        if (face is not ("front" or "rear")) throw ApiException.Invalid("face", "Face must be front or rear.");
        if (file.Length == 0) throw ApiException.Invalid("file", "The file is empty.");
        if (file.Length > MaxImageBytes) throw ApiException.Invalid("file", "Images can be at most 2 MB.");
        var model = await db.Models.FirstOrDefaultAsync(m => m.Id == id, ct) ?? throw ApiException.NotFound("Model", id);

        await using var stream = file.OpenReadStream();
        var header = new byte[8];
        var read = await stream.ReadAtLeastAsync(header, header.Length, throwOnEndOfStream: false, ct);
        var ext = IsPng(header, read) ? ".png" : IsJpeg(header, read) ? ".jpg"
            : throw ApiException.Invalid("file", "Only PNG or JPEG images are accepted.");
        stream.Position = 0;

        var path = await files.SaveAsync("models", "image" + ext, stream, ct);
        var old = face == "front" ? model.FrontImagePath : model.RearImagePath;
        if (face == "front") model.FrontImagePath = path; else model.RearImagePath = path;
        await db.SaveChangesAsync(ct);
        if (old is not null) files.Delete(old);
        return await GetAsync(id, ct);
    }

    public async Task<ModelDto> RemoveImageAsync(long id, string face, CancellationToken ct)
    {
        if (face is not ("front" or "rear")) throw ApiException.Invalid("face", "Face must be front or rear.");
        var model = await db.Models.FirstOrDefaultAsync(m => m.Id == id, ct) ?? throw ApiException.NotFound("Model", id);
        var old = face == "front" ? model.FrontImagePath : model.RearImagePath;
        if (face == "front") model.FrontImagePath = null; else model.RearImagePath = null;
        await db.SaveChangesAsync(ct);
        if (old is not null) files.Delete(old);
        return await GetAsync(id, ct);
    }

    public async Task<(Stream Stream, string ContentType)> GetImageAsync(long id, string face, CancellationToken ct)
    {
        var model = await db.Models.AsNoTracking().FirstOrDefaultAsync(m => m.Id == id, ct) ?? throw ApiException.NotFound("Model", id);
        var path = face == "rear" ? model.RearImagePath : model.FrontImagePath;
        if (path is null || !files.Exists(path)) throw ApiException.NotFound($"{face} image of model", id);
        return (files.OpenRead(path), path.EndsWith(".png") ? "image/png" : "image/jpeg");
    }

    // ---- templates (replace the whole list) ----
    public async Task<List<PointTemplateDto>> PointTemplatesAsync(long modelId, CancellationToken ct)
    {
        await RequireModelAsync(modelId, ct);
        return await db.ModelPointTemplates.AsNoTracking().Where(t => t.ModelId == modelId).OrderBy(t => t.Id)
            .Select(t => new PointTemplateDto(t.Id, t.Name, t.Role, t.Address, t.DataType, t.Scale, t.Offset, t.Unit, t.DefaultLow, t.DefaultHigh, t.DefaultSeverity))
            .ToListAsync(ct);
    }

    public async Task<List<PointTemplateDto>> SetPointTemplatesAsync(long modelId, List<PointTemplateDto> list, CancellationToken ct)
    {
        await RequireModelAsync(modelId, ct);
        for (var i = 0; i < list.Count; i++) await ValidateItemAsync(pointValidator, list[i], $"[{i}]", ct);
        Duplicate(list.Select(t => t.Name), "name");
        db.ModelPointTemplates.RemoveRange(await db.ModelPointTemplates.Where(t => t.ModelId == modelId).ToListAsync(ct));
        db.ModelPointTemplates.AddRange(list.Select(t => new ModelPointTemplate
        {
            ModelId = modelId, Name = t.Name.Trim(), Role = t.Role, Address = t.Address.Trim(), DataType = t.DataType, Scale = t.Scale,
            Offset = t.Offset, Unit = t.Unit, DefaultLow = t.DefaultLow, DefaultHigh = t.DefaultHigh, DefaultSeverity = t.DefaultSeverity,
        }));
        await db.SaveChangesAsync(ct);
        return await PointTemplatesAsync(modelId, ct);
    }

    public async Task<List<PowerPortTemplateDto>> PowerPortTemplatesAsync(long modelId, CancellationToken ct)
    {
        await RequireModelAsync(modelId, ct);
        return await db.ModelPowerPortTemplates.AsNoTracking().Where(t => t.ModelId == modelId)
            .OrderBy(t => t.Kind).ThenBy(t => t.PortIndex)
            .Select(t => new PowerPortTemplateDto(t.Id, t.Name, t.PortIndex, t.Kind, t.Connector)).ToListAsync(ct);
    }

    public async Task<List<PowerPortTemplateDto>> SetPowerPortTemplatesAsync(long modelId, List<PowerPortTemplateDto> list, CancellationToken ct)
    {
        await RequireModelAsync(modelId, ct);
        for (var i = 0; i < list.Count; i++) await ValidateItemAsync(portValidator, list[i], $"[{i}]", ct);
        Duplicate(list.Select(p => $"{p.Kind} {p.PortIndex}"), "portIndex");
        db.ModelPowerPortTemplates.RemoveRange(await db.ModelPowerPortTemplates.Where(t => t.ModelId == modelId).ToListAsync(ct));
        db.ModelPowerPortTemplates.AddRange(list.Select(p => new ModelPowerPortTemplate
            { ModelId = modelId, Name = p.Name.Trim(), PortIndex = p.PortIndex, Kind = p.Kind, Connector = p.Connector }));
        await db.SaveChangesAsync(ct);
        return await PowerPortTemplatesAsync(modelId, ct);
    }

    // ---- helpers ----
    private IQueryable<ModelDto> Query() =>
        from m in db.Models.AsNoTracking()
        join mk in db.Makes on m.MakeId equals mk.Id
        select new ModelDto
        {
            Id = m.Id, MakeId = m.MakeId, MakeName = mk.Name, Name = m.Name, PartNumber = m.PartNumber, EndOfLife = m.EndOfLife, ItemClass = m.ItemClass, Mounting = m.Mounting,
            RuHeight = m.RuHeight, HeightMm = m.HeightMm, WidthMm = m.WidthMm, DepthMm = m.DepthMm, WeightKg = m.WeightKg,
            NameplateW = m.NameplateW, TypicalW = m.TypicalW, PsuCount = m.PsuCount, TotalU = m.TotalU, FullDepth = m.FullDepth,
            HasFrontImage = m.FrontImagePath != null, HasRearImage = m.RearImagePath != null,
            ItemCount = db.Items.Count(i => i.ModelId == m.Id),
        };

    private async Task ValidateAsync(ModelWriteDto dto, ItemModel? current, CancellationToken ct)
    {
        await modelValidator.EnsureValidAsync(dto, ct);
        if (!await db.Makes.AnyAsync(m => m.Id == dto.MakeId, ct)) throw ApiException.Invalid("makeId", $"Make {dto.MakeId} does not exist.");
        var name = dto.Name.Trim();
        if (await db.Models.AnyAsync(m => m.MakeId == dto.MakeId && m.Name.ToLower() == name.ToLower() && m.Id != (current == null ? 0 : current.Id), ct))
            throw ApiException.Conflict($"This make already has a model named {name}.");
        if (current is not null && current.ItemClass != dto.ItemClass && await db.Items.AnyAsync(i => i.ModelId == current.Id, ct))
            throw ApiException.Conflict("The class of a model that is in use cannot be changed.");
    }

    private static void Apply(ItemModel m, ModelWriteDto d)
    {
        m.MakeId = d.MakeId; m.Name = d.Name.Trim(); m.PartNumber = string.IsNullOrWhiteSpace(d.PartNumber) ? null : d.PartNumber.Trim();
        m.EndOfLife = d.EndOfLife; m.ItemClass = d.ItemClass; m.Mounting = d.Mounting;
        m.RuHeight = d.Mounting is "rackable" or "shelf" ? d.RuHeight : d.Mounting == "zero_u" ? 0 : d.RuHeight;
        m.HeightMm = d.HeightMm; m.WidthMm = d.WidthMm; m.DepthMm = d.DepthMm; m.WeightKg = d.WeightKg;
        m.NameplateW = d.NameplateW; m.TypicalW = d.TypicalW; m.PsuCount = d.PsuCount;
        m.FullDepth = d.FullDepth && d.Mounting is "rackable" or "shelf";
        m.TotalU = d.ItemClass == ItemClasses.Cabinet ? d.TotalU ?? ModelRules.DefaultCabinetU : null;
    }

    private async Task RequireModelAsync(long id, CancellationToken ct)
    {
        if (!await db.Models.AnyAsync(m => m.Id == id, ct)) throw ApiException.NotFound("Model", id);
    }

    private static async Task ValidateItemAsync<T>(IValidator<T> v, T item, string prefix, CancellationToken ct)
    {
        var r = await v.ValidateAsync(item, ct);
        if (!r.IsValid)
            throw ApiException.Invalid(r.Errors.GroupBy(e => prefix + "." + char.ToLowerInvariant(e.PropertyName[0]) + e.PropertyName[1..])
                .ToDictionary(g => g.Key, g => g.Select(e => e.ErrorMessage).ToArray()));
    }

    private static void Duplicate(IEnumerable<string> keys, string field)
    {
        var dup = keys.GroupBy(k => k.Trim(), StringComparer.OrdinalIgnoreCase).FirstOrDefault(g => g.Count() > 1);
        if (dup is not null) throw ApiException.Invalid(field, $"'{dup.Key}' appears more than once.");
    }

    private static bool IsPng(byte[] h, int n) => n >= 8 && h[0] == 0x89 && h[1] == 0x50 && h[2] == 0x4E && h[3] == 0x47;
    private static bool IsJpeg(byte[] h, int n) => n >= 3 && h[0] == 0xFF && h[1] == 0xD8 && h[2] == 0xFF;
}

/// <summary>A model in the library, with its make name and how many items use it.</summary>
public sealed class ModelDto
{
    public long Id { get; set; }
    public long MakeId { get; set; }
    public string MakeName { get; set; } = "";
    public string Name { get; set; } = "";
    public string? PartNumber { get; set; }
    public DateOnly? EndOfLife { get; set; }
    public string ItemClass { get; set; } = "";
    public string Mounting { get; set; } = "";
    public int? RuHeight { get; set; }
    public bool FullDepth { get; set; }
    public double? HeightMm { get; set; }
    public double? WidthMm { get; set; }
    public double? DepthMm { get; set; }
    public double? WeightKg { get; set; }
    public double? NameplateW { get; set; }
    public double? TypicalW { get; set; }
    public int? PsuCount { get; set; }
    public int? TotalU { get; set; }
    public bool HasFrontImage { get; set; }
    public bool HasRearImage { get; set; }
    public int ItemCount { get; set; }
}
