using System.Globalization;
using System.Text.Json;
using Dcim.Api.Common.Errors;
using Dcim.Api.Common.Paging;
using Dcim.Api.Database;
using Dcim.Api.Database.Entities;
using Dcim.Api.Modules.Assets;
using FluentValidation;
using Microsoft.EntityFrameworkCore;

namespace Dcim.Api.Modules.Admin;

/// <summary>Pick-lists, custom field definitions, required fields and the audit log.</summary>
public sealed class AdminService(
    DcimDbContext db, IValidator<PicklistWriteDto> picklistValidator, IValidator<CustomFieldWriteDto> fieldValidator)
{
    // ================================================= pick-lists
    public async Task<List<PicklistDto>> PicklistsAsync(string? listType, CancellationToken ct)
    {
        var q = db.Picklists.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(listType)) q = q.Where(p => p.ListType == listType);
        return await q.OrderBy(p => p.ListType).ThenBy(p => p.SortOrder).ThenBy(p => p.Value)
            .Select(p => new PicklistDto(p.Id, p.ListType, p.Value, p.SortOrder)).ToListAsync(ct);
    }

    public async Task<PicklistDto> CreatePicklistAsync(PicklistWriteDto dto, CancellationToken ct)
    {
        await picklistValidator.EnsureValidAsync(dto, ct);
        var value = dto.Value.Trim();
        await EnsurePicklistFreeAsync(dto.ListType, value, 0, ct);
        var order = dto.SortOrder
            ?? ((await db.Picklists.Where(p => p.ListType == dto.ListType).MaxAsync(p => (int?)p.SortOrder, ct) ?? 0) + 1);
        var row = new Picklist { ListType = dto.ListType, Value = value, SortOrder = order };
        db.Picklists.Add(row);
        await db.SaveChangesAsync(ct);
        return new PicklistDto(row.Id, row.ListType, row.Value, row.SortOrder);
    }

    public async Task<PicklistDto> UpdatePicklistAsync(long id, PicklistWriteDto dto, CancellationToken ct)
    {
        await picklistValidator.EnsureValidAsync(dto, ct);
        var row = await db.Picklists.FirstOrDefaultAsync(p => p.Id == id, ct) ?? throw ApiException.NotFound("Pick-list value", id);
        var value = dto.Value.Trim();
        await EnsurePicklistFreeAsync(dto.ListType, value, id, ct);
        row.ListType = dto.ListType;
        row.Value = value;
        if (dto.SortOrder is { } order) row.SortOrder = order;
        await db.SaveChangesAsync(ct);
        return new PicklistDto(row.Id, row.ListType, row.Value, row.SortOrder);
    }

    public async Task DeletePicklistAsync(long id, CancellationToken ct)
    {
        var row = await db.Picklists.FirstOrDefaultAsync(p => p.Id == id, ct) ?? throw ApiException.NotFound("Pick-list value", id);
        db.Picklists.Remove(row);
        await db.SaveChangesAsync(ct);
    }

    private async Task EnsurePicklistFreeAsync(string listType, string value, long ownId, CancellationToken ct)
    {
        if (await db.Picklists.AnyAsync(p => p.ListType == listType && p.Value.ToLower() == value.ToLower() && p.Id != ownId, ct))
            throw ApiException.Conflict($"{value} is already in the {listType} list.");
    }

    // ================================================= custom fields
    public async Task<List<CustomFieldDto>> CustomFieldsAsync(string? itemClass, CancellationToken ct)
    {
        var defs = await db.CustomFieldDefs.AsNoTracking().OrderBy(d => d.DisplayOrder).ThenBy(d => d.Id).ToListAsync(ct);
        if (!string.IsNullOrWhiteSpace(itemClass))
            defs = defs.Where(d => d.ItemClasses.Length == 0 || d.ItemClasses.Contains(itemClass)).ToList();
        var used = await db.Database
            .SqlQuery<KeyCount>($"SELECT k AS \"Key\", count(*)::int AS \"Count\" FROM items, jsonb_object_keys(custom_fields) AS k GROUP BY k")
            .ToDictionaryAsync(x => x.Key, x => x.Count, ct);
        return defs.Select(d => ToDto(d, used.GetValueOrDefault(Key(d.Id)))).ToList();
    }

    public async Task<CustomFieldDto> GetCustomFieldAsync(long id, CancellationToken ct)
    {
        var def = await db.CustomFieldDefs.AsNoTracking().FirstOrDefaultAsync(d => d.Id == id, ct) ?? throw ApiException.NotFound("Custom field", id);
        return ToDto(def, (await ValuesAsync(id, ct)).Count);
    }

    public async Task<CustomFieldDto> CreateCustomFieldAsync(CustomFieldWriteDto dto, CancellationToken ct)
    {
        await fieldValidator.EnsureValidAsync(dto, ct);
        var label = dto.Label.Trim();
        await EnsureLabelFreeAsync(label, 0, ct);
        var def = new CustomFieldDef();
        Apply(def, dto, label);
        db.CustomFieldDefs.Add(def);
        await db.SaveChangesAsync(ct);
        return ToDto(def, 0);
    }

    public async Task<CustomFieldDto> UpdateCustomFieldAsync(long id, CustomFieldWriteDto dto, CancellationToken ct)
    {
        await fieldValidator.EnsureValidAsync(dto, ct);
        var def = await db.CustomFieldDefs.FirstOrDefaultAsync(d => d.Id == id, ct) ?? throw ApiException.NotFound("Custom field", id);
        var label = dto.Label.Trim();
        await EnsureLabelFreeAsync(label, id, ct);

        var values = await ValuesAsync(id, ct);
        if (values.Count > 0)
        {
            var textTypes = new[] { "text", "textarea" };
            if (def.FieldType != dto.FieldType && !(textTypes.Contains(def.FieldType) && textTypes.Contains(dto.FieldType)))
                throw ApiException.Conflict($"{values.Count} item(s) hold a value for this field, so its type cannot be changed.");

            if (dto.FieldType is "select" or "multiselect")
            {
                var kept = CustomFieldRules.Clean(dto.Options);
                var inUse = values.SelectMany(Picked).Distinct().Where(v => !kept.Contains(v)).ToList();
                if (inUse.Count > 0)
                    throw ApiException.Conflict($"Option {string.Join(", ", inUse)} is in use and cannot be removed.");
            }
            if (dto.IsUnique && !def.IsUnique)
            {
                var twice = values.GroupBy(v => v).FirstOrDefault(g => g.Count() > 1);
                if (twice is not null) throw ApiException.Conflict($"{twice.Count()} items share the value {twice.Key}, so the field cannot be made unique.");
            }
        }

        Apply(def, dto, label);
        await db.SaveChangesAsync(ct);
        return ToDto(def, values.Count);
    }

    /// <summary>Removes the definition and the values items hold for it.</summary>
    public async Task DeleteCustomFieldAsync(long id, CancellationToken ct)
    {
        var def = await db.CustomFieldDefs.FirstOrDefaultAsync(d => d.Id == id, ct) ?? throw ApiException.NotFound("Custom field", id);
        var key = Key(id);
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await db.Database.ExecuteSqlAsync(
            $"UPDATE items SET custom_fields = custom_fields - {key} WHERE jsonb_exists(custom_fields, {key})", ct);
        db.CustomFieldDefs.Remove(def);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }

    private async Task EnsureLabelFreeAsync(string label, long ownId, CancellationToken ct)
    {
        if (await db.CustomFieldDefs.AnyAsync(d => d.Label.ToLower() == label.ToLower() && d.Id != ownId, ct))
            throw ApiException.Conflict($"A custom field named {label} already exists.");
    }

    /// <summary>The stored value of one field on every item that has it (arrays as JSON text).</summary>
    private async Task<List<string>> ValuesAsync(long id, CancellationToken ct)
    {
        var key = Key(id);
        return await db.Database
            .SqlQuery<string>($"SELECT custom_fields ->> {key} AS \"Value\" FROM items WHERE jsonb_exists(custom_fields, {key})")
            .ToListAsync(ct);
    }

    private static IEnumerable<string> Picked(string stored)
    {
        if (!stored.StartsWith('[')) return [stored];
        try { return JsonSerializer.Deserialize<string[]>(stored) ?? []; }
        catch (JsonException) { return [stored]; }
    }

    private static void Apply(CustomFieldDef def, CustomFieldWriteDto dto, string label)
    {
        def.Label = label;
        def.FieldType = dto.FieldType;
        var options = CustomFieldRules.Clean(dto.Options);
        def.Options = dto.FieldType is "select" or "multiselect" ? JsonSerializer.Serialize(options) : null;
        def.ItemClasses = (dto.ItemClasses ?? []).Distinct().ToArray();
        def.IsRequired = dto.IsRequired;
        def.IsUnique = dto.IsUnique && (dto.FieldType is "text" or "number");
        def.DisplayOrder = dto.DisplayOrder;
    }

    private static CustomFieldDto ToDto(CustomFieldDef d, int usedBy) => new(
        d.Id, d.Label, d.FieldType, d.Options is null ? [] : JsonSerializer.Deserialize<string[]>(d.Options) ?? [],
        d.ItemClasses, d.IsRequired, d.IsUnique, d.DisplayOrder, usedBy);

    private static string Key(long id) => id.ToString(CultureInfo.InvariantCulture);

    private sealed record KeyCount(string Key, int Count);

    // ================================================= required fields
    public async Task<RequiredFieldsDto> RequiredFieldsAsync(CancellationToken ct)
    {
        var rows = await db.RequiredFields.AsNoTracking().OrderBy(r => r.FieldName).ToListAsync(ct);
        var byClass = ItemClasses.All.ToDictionary(c => c, c => rows.Where(r => r.ItemClass == c).Select(r => r.FieldName).ToList());
        var fields = ItemRules.RequirableFields.Keys.Select(f => new RequirableFieldDto(f, ItemRules.FieldLabel(f))).ToList();
        return new RequiredFieldsDto(fields, byClass);
    }

    public async Task<List<string>> RequiredFieldsAsync(string itemClass, CancellationToken ct)
    {
        EnsureClass(itemClass);
        return await db.RequiredFields.AsNoTracking().Where(r => r.ItemClass == itemClass).OrderBy(r => r.FieldName)
            .Select(r => r.FieldName).ToListAsync(ct);
    }

    /// <summary>Replaces the required fields of one item class.</summary>
    public async Task<List<string>> SetRequiredFieldsAsync(string itemClass, List<string> fields, CancellationToken ct)
    {
        EnsureClass(itemClass);
        var wanted = fields.Select(f => f.Trim()).Distinct().ToList();
        var unknown = wanted.Where(f => !ItemRules.RequirableFields.ContainsKey(f)).ToList();
        if (unknown.Count > 0) throw ApiException.Invalid("fields", $"Cannot be made required: {string.Join(", ", unknown)}.");

        var current = await db.RequiredFields.Where(r => r.ItemClass == itemClass).ToListAsync(ct);
        db.RequiredFields.RemoveRange(current.Where(r => !wanted.Contains(r.FieldName)));
        db.RequiredFields.AddRange(wanted.Where(f => current.All(r => r.FieldName != f))
            .Select(f => new RequiredField { ItemClass = itemClass, FieldName = f }));
        await db.SaveChangesAsync(ct);
        return await RequiredFieldsAsync(itemClass, ct);
    }

    private static void EnsureClass(string itemClass)
    {
        if (!ItemClasses.All.Contains(itemClass)) throw ApiException.NotFound("Item class", itemClass);
    }

    // ================================================= audit log
    public async Task<PagedResult<AuditEntryDto>> AuditAsync(
        string? entityType, string? entityId, string? user, string? action, string? search,
        DateTimeOffset? from, DateTimeOffset? to, PageRequest page, CancellationToken ct)
    {
        var q = db.AuditLogs.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(entityType)) q = q.Where(a => a.EntityType == entityType);
        if (!string.IsNullOrWhiteSpace(entityId)) q = q.Where(a => a.EntityId == entityId);
        if (!string.IsNullOrWhiteSpace(user)) q = q.Where(a => a.Username == user);
        if (!string.IsNullOrWhiteSpace(action)) q = q.Where(a => a.Action == action);
        if (from is { } f) { var utc = f.UtcDateTime; q = q.Where(a => a.Ts >= utc); }
        if (to is { } t) { var utc = t.UtcDateTime; q = q.Where(a => a.Ts <= utc); }
        if (!string.IsNullOrWhiteSpace(search))
        {
            var like = $"%{search.Trim()}%";
            q = q.Where(a => EF.Functions.ILike(a.Field!, like) || EF.Functions.ILike(a.OldValue!, like) || EF.Functions.ILike(a.NewValue!, like));
        }

        var total = await q.CountAsync(ct);
        var rows = await q.OrderByDescending(a => a.Ts).ThenByDescending(a => a.Id)
            .Skip((page.SafePage - 1) * page.SafePageSize).Take(page.SafePageSize)
            .Select(a => new AuditEntryDto(a.Id, a.Ts, a.Username, a.EntityType, a.EntityId, a.Action, a.Field, a.OldValue, a.NewValue, a.Ip))
            .ToListAsync(ct);
        return new PagedResult<AuditEntryDto>(rows, total, page.SafePage, page.SafePageSize);
    }

    public async Task<AuditFacetsDto> AuditFacetsAsync(CancellationToken ct) => new(
        await db.AuditLogs.AsNoTracking().Select(a => a.EntityType).Distinct().OrderBy(x => x).ToListAsync(ct),
        await db.AuditLogs.AsNoTracking().Select(a => a.Username).Distinct().OrderBy(x => x).ToListAsync(ct));
}

public sealed class PicklistWriteValidator : AbstractValidator<PicklistWriteDto>
{
    public PicklistWriteValidator()
    {
        RuleFor(x => x.ListType).NotEmpty().Matches("^[a-z][a-z0-9_]{0,39}$")
            .WithMessage("List type is lower-case letters, digits and underscores (max 40).");
        RuleFor(x => x.Value).NotEmpty().MaximumLength(200);
        RuleFor(x => x.SortOrder).GreaterThanOrEqualTo(0).When(x => x.SortOrder is not null);
    }
}

public sealed class CustomFieldWriteValidator : AbstractValidator<CustomFieldWriteDto>
{
    public static readonly string[] FieldTypes = ["text", "textarea", "number", "date", "checkbox", "select", "multiselect"];

    public CustomFieldWriteValidator()
    {
        RuleFor(x => x.Label).NotEmpty().MaximumLength(100);
        RuleFor(x => x.FieldType).Must(t => FieldTypes.Contains(t)).WithMessage($"Type must be one of: {string.Join(", ", FieldTypes)}.");
        RuleFor(x => x.Options).Must(o => CustomFieldRules.Clean(o).Length > 0).When(x => x.FieldType is "select" or "multiselect")
            .WithMessage("A list field needs at least one option.");
        RuleFor(x => x.Options).Must(o => CustomFieldRules.Clean(o).All(v => v.Length <= 200)).WithMessage("Options can be at most 200 characters.");
        RuleFor(x => x.ItemClasses).Must(c => (c ?? []).All(v => ItemClasses.All.Contains(v))).WithMessage("Unknown item class.");
        RuleFor(x => x.IsUnique).Equal(false).When(x => x.FieldType is not ("text" or "number"))
            .WithMessage("Only text and number fields can be unique.");
        RuleFor(x => x.IsRequired).Equal(false).When(x => x.FieldType == "checkbox")
            .WithMessage("A checkbox cannot be required.");
    }
}
