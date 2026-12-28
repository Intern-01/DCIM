using System.Text.Json;
using Dcim.Api.Common;
using Dcim.Api.Common.Errors;
using Dcim.Api.Common.Files;
using Dcim.Api.Common.Paging;
using Dcim.Api.Database;
using Dcim.Api.Database.Entities;
using Dcim.Api.Modules.FloorPlans;
using Dcim.Api.Modules.Racks;
using FluentValidation;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace Dcim.Api.Modules.Assets;

public sealed class ItemService(
    DcimDbContext db, RackRules rackRules, FloorPlanRules floorRules, CustomFieldRules customFields, IFileStorage files,
    Dcim.Api.Modules.Telemetry.DerivedValues derived, IValidator<ItemWriteDto> validator, IValidator<RackPositionDto> positionValidator,
    IValidator<CloneDto> cloneValidator, IValidator<BulkPatchDto> bulkValidator, Dcim.Api.Common.Security.LocationScope scope)
{
    // =========================================================== read
    public async Task<PagedResult<ItemListDto>> ListAsync(ItemFilter filter, PageRequest page, CancellationToken ct)
    {
        var index = await LocationIndex.LoadAsync(db, ct);
        var result = await Filtered(filter, index, await scope.AllowedAsync(ct)).ToPagedAsync(page, nameof(ItemListDto.Name), ct);
        foreach (var row in result.Items) row.LocationPath = index.Path(row.LocationId);
        return result;
    }

    public const int MaxPlaced = 5000;

    /// <summary>All matching items at once, location by location, so the page can group them by row and cabinet.</summary>
    public async Task<PlacedItemsDto> PlacedAsync(ItemFilter filter, CancellationToken ct)
    {
        var index = await LocationIndex.LoadAsync(db, ct);
        var query = Filtered(filter, index, await scope.AllowedAsync(ct));
        var rows = await query.OrderBy(i => i.LocationId).ThenBy(i => i.Name).ThenBy(i => i.Id).Take(MaxPlaced).ToListAsync(ct);
        foreach (var row in rows) row.LocationPath = index.Path(row.LocationId);
        await FillRackFiguresAsync(rows.Where(r => r.ItemClass == ItemClasses.Cabinet).ToList(), ct);
        return new PlacedItemsDto(rows, rows.Count < MaxPlaced ? rows.Count : await query.CountAsync(ct));
    }

    /// <summary>Space and power of many cabinets at once; whatever the filter left out still counts.</summary>
    private async Task FillRackFiguresAsync(List<ItemListDto> cabinets, CancellationToken ct)
    {
        if (cabinets.Count == 0) return;
        var ids = cabinets.Select(c => c.Id).ToList();
        var totals = await db.CabinetDetails.AsNoTracking().Where(d => ids.Contains(d.ItemId)).ToDictionaryAsync(d => d.ItemId, d => new { d.TotalU, d.PowerLimitKw }, ct);
        var budgets = await (from i in db.Items.AsNoTracking()
                             join m in db.Models on i.ModelId equals m.Id
                             where i.CabinetId != null && ids.Contains(i.CabinetId.Value) && i.Status != ItemStatuses.Archived
                             group i.BudgetedW ?? m.TypicalW ?? m.NameplateW ?? 0 by i.CabinetId!.Value)
            .Select(g => new { g.Key, W = g.Sum() }).ToDictionaryAsync(g => g.Key, g => g.W, ct);
        var live = await derived.RacksAsync(ids, ct);
        var contents = (await (from i in db.Items.AsNoTracking()
                               join m in db.Models on i.ModelId equals m.Id
                               where i.CabinetId != null && ids.Contains(i.CabinetId.Value) && i.UPosition != null && (m.Mounting == "rackable" || m.Mounting == "shelf")
                               select new { CabinetId = i.CabinetId!.Value, U = i.UPosition!.Value, m.RuHeight }).ToListAsync(ct)).ToLookup(c => c.CabinetId);
        foreach (var cabinet in cabinets)
        {
            var details = totals.GetValueOrDefault(cabinet.Id);
            var totalU = details?.TotalU ?? RackRules.DefaultTotalU;
            cabinet.PowerLimitKw = details?.PowerLimitKw;
            cabinet.BudgetedKw = Math.Round(budgets.GetValueOrDefault(cabinet.Id) / 1000, 2);
            cabinet.MeasuredKw = live.GetValueOrDefault(cabinet.Id)?.MeasuredKw;
            cabinet.TotalU = totalU;
            cabinet.UsedU = RackRules.UsedUnits(totalU, contents[cabinet.Id].Select(c => (c.U, Math.Max(1, c.RuHeight ?? 1)))).Count(x => x);
        }
    }

    /// <summary>Every item matching the filter (for exports), capped.</summary>
    public async Task<List<ItemListDto>> AllAsync(ItemFilter filter, int max, CancellationToken ct)
    {
        var index = await LocationIndex.LoadAsync(db, ct);
        var rows = await Filtered(filter, index, await scope.AllowedAsync(ct)).OrderBy(i => i.Name).Take(max).ToListAsync(ct);
        foreach (var row in rows) row.LocationPath = index.Path(row.LocationId);
        return rows;
    }

    private IQueryable<ItemListDto> Filtered(ItemFilter f, LocationIndex index, HashSet<long>? allowed)
    {
        var q = db.Items.AsNoTracking();
        if (allowed is not null) { var visible = allowed.ToList(); q = q.Where(i => visible.Contains(i.LocationId)); }
        if (f.ItemClass == ItemFilter.Devices) q = q.Where(i => i.ItemClass != ItemClasses.Cabinet);
        else if (!string.IsNullOrWhiteSpace(f.ItemClass)) q = q.Where(i => i.ItemClass == f.ItemClass);
        if (!string.IsNullOrWhiteSpace(f.Status)) q = q.Where(i => i.Status == f.Status);
        if (f.CabinetId is not null) q = q.Where(i => i.CabinetId == f.CabinetId);
        if (f.LocationId is { } loc)
        {
            var ids = index.SelfAndDescendants(loc).ToList();
            q = q.Where(i => ids.Contains(i.LocationId));
        }
        if (!string.IsNullOrWhiteSpace(f.Search))
        {
            var s = $"%{f.Search.Trim()}%";
            q = q.Where(i => EF.Functions.ILike(i.Name, s) || EF.Functions.ILike(i.Alias ?? "", s) || EF.Functions.ILike(i.SerialNo ?? "", s)
                             || EF.Functions.ILike(i.AssetTag ?? "", s) || EF.Functions.ILike(i.Hostname ?? "", s) || EF.Functions.ILike(i.MgmtIp ?? "", s));
        }
        return from i in q
               join m0 in db.Models on i.ModelId equals m0.Id into mj
               from m in mj.DefaultIfEmpty()
               join k0 in db.Makes on m.MakeId equals k0.Id into kj
               from k in kj.DefaultIfEmpty()
               join c0 in db.Items on i.CabinetId equals c0.Id into cj
               from c in cj.DefaultIfEmpty()
               join d0 in db.CabinetDetails on (i.CabinetId ?? i.Id) equals d0.ItemId into dj
               from d in dj.DefaultIfEmpty()
               join r0 in db.Rows on d.RowId equals r0.Id into rj
               from r in rj.DefaultIfEmpty()
               select new ItemListDto
               {
                   Id = i.Id, Name = i.Name, ItemClass = i.ItemClass, Status = i.Status, MakeName = k.Name, ModelName = m.Name,
                   RuHeight = m.RuHeight, LocationId = i.LocationId, CabinetId = i.CabinetId, CabinetName = c.Name,
                   RowName = r.Name, UPosition = i.UPosition, Face = i.Face, SerialNo = i.SerialNo, AssetTag = i.AssetTag, Hostname = i.Hostname,
                   MgmtIp = i.MgmtIp, Customer = i.Customer, Department = i.Department, Owner = i.Owner, BudgetedW = i.BudgetedW,
                   CreatedAt = i.CreatedAt, UpdatedAt = i.UpdatedAt,
               };
    }

    public async Task<ItemDto> GetAsync(long id, CancellationToken ct)
    {
        var i = await db.Items.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw ApiException.NotFound("Item", id);
        await scope.EnsureVisibleAsync(i.LocationId, "Item", id, ct);
        var model = i.ModelId is null ? null : await db.Models.AsNoTracking().FirstOrDefaultAsync(m => m.Id == i.ModelId, ct);
        var make = model is null ? null : await db.Makes.AsNoTracking().Where(k => k.Id == model.MakeId).Select(k => k.Name).FirstOrDefaultAsync(ct);
        var cabinetName = i.CabinetId is null ? null : await db.Items.AsNoTracking().Where(c => c.Id == i.CabinetId).Select(c => c.Name).FirstOrDefaultAsync(ct);
        var cab = await db.CabinetDetails.AsNoTracking().FirstOrDefaultAsync(c => c.ItemId == id, ct);
        var rowName = cab?.RowId is { } rowId ? await db.Rows.Where(r => r.Id == rowId).Select(r => r.Name).FirstOrDefaultAsync(ct) : null;
        var pwr = await db.PowerEquipmentDetails.AsNoTracking().FirstOrDefaultAsync(p => p.ItemId == id, ct);
        var ports = await db.PowerPorts.AsNoTracking().Where(p => p.ItemId == id).OrderBy(p => p.Kind).ThenBy(p => p.PortIndex)
            .Select(p => new PowerPortDto(p.Id, p.Name, p.PortIndex, p.Kind, p.Connector, p.BudgetedW)).ToListAsync(ct);
        var index = await LocationIndex.LoadAsync(db, ct);

        return new ItemDto
        {
            Id = i.Id, Name = i.Name, Alias = i.Alias, ItemClass = i.ItemClass, ModelId = i.ModelId, ModelName = model?.Name,
            MakeName = make, Mounting = model?.Mounting, RuHeight = model?.RuHeight, WidthMm = i.WidthMm ?? model?.WidthMm,
            HeightMm = i.HeightMm ?? model?.HeightMm, DepthMm = i.DepthMm ?? model?.DepthMm, Size = SizeDto.Of(i), ModelSize = SizeDto.Of(model), LocationId = i.LocationId,
            LocationPath = index.Path(i.LocationId), CabinetId = i.CabinetId, CabinetName = cabinetName, UPosition = i.UPosition,
            Face = i.Face, Rails = i.Rails, ZeroUSide = i.ZeroUSide, SensorPosition = i.SensorPosition, GridCol = i.GridCol,
            GridRow = i.GridRow, RotationDeg = i.RotationDeg, SerialNo = i.SerialNo, AssetTag = i.AssetTag, Function = i.Function,
            Owner = i.Owner, Department = i.Department, Customer = i.Customer, Hostname = i.Hostname, MgmtIp = i.MgmtIp,
            BudgetedW = i.BudgetedW, Status = i.Status, PoNo = i.PoNo, PurchaseDate = i.PurchaseDate, InstallDate = i.InstallDate,
            WarrantyExpiry = i.WarrantyExpiry, Vendor = i.Vendor, Notes = i.Notes, CustomFields = JsonDocument.Parse(i.CustomFields).RootElement.Clone(),
            Cabinet = cab is null ? null : new CabinetDetailsDto(cab.TotalU, cab.RowId, rowName, cab.MaxWeightKg, cab.PowerLimitKw),
            Power = pwr is null ? null : new PowerDetailsDto(pwr.RatingKva, pwr.RatingKw, pwr.InputVoltage, pwr.OutputVoltage, pwr.Phase,
                pwr.RedundancyGroup, pwr.FuelTankL, pwr.RatingA, pwr.Metered, pwr.FuelUseLPerKwh),
            PowerPorts = ports,
            ContentCount = await db.Items.CountAsync(c => c.CabinetId == id, ct),
            AttachmentCount = await db.Attachments.CountAsync(a => a.OwnerType == "item" && a.OwnerId == id, ct),
            CreatedAt = i.CreatedAt, UpdatedAt = i.UpdatedAt,
        };
    }

    // =========================================================== write
    public async Task<ItemDto> CreateAsync(ItemWriteDto dto, CancellationToken ct) => await GetAsync(await CreateIdAsync(dto, ct), ct);

    /// <summary>Creates an item and its details/power ports; returns the new id (used by import too).</summary>
    public async Task<long> CreateIdAsync(ItemWriteDto dto, CancellationToken ct)
    {
        var (model, locationId, placement, customJson) = await ValidateAsync(dto, null, ct);
        await using var tx = await OwnTransactionAsync(ct);

        var item = new Item();
        Apply(item, dto, locationId, placement, customJson);
        db.Items.Add(item);
        await db.SaveChangesAsync(ct);

        if (item.ItemClass == ItemClasses.Cabinet)
            db.CabinetDetails.Add(new CabinetDetail
            {
                ItemId = item.Id, TotalU = model.TotalU ?? RackRules.DefaultTotalU, RowId = dto.Cabinet?.RowId,
                MaxWeightKg = dto.Cabinet?.MaxWeightKg, PowerLimitKw = dto.Cabinet?.PowerLimitKw,
            });
        if (ItemRules.HasPowerDetails(item.ItemClass)) db.PowerEquipmentDetails.Add(ToPower(item.Id, dto.Power ?? new PowerDetailsDto()));
        var templates = await db.ModelPowerPortTemplates.AsNoTracking().Where(t => t.ModelId == model.Id).ToListAsync(ct);
        db.PowerPorts.AddRange(templates.Select(t => new PowerPort { ItemId = item.Id, Name = t.Name, PortIndex = t.PortIndex, Kind = t.Kind, Connector = t.Connector }));
        await db.SaveChangesAsync(ct);

        if (tx is not null) await tx.CommitAsync(ct);
        return item.Id;
    }

    public async Task<ItemDto> UpdateAsync(long id, ItemWriteDto dto, CancellationToken ct)
    {
        var item = await db.Items.FirstOrDefaultAsync(i => i.Id == id, ct) ?? throw ApiException.NotFound("Item", id);
        if (dto.ItemClass != item.ItemClass) throw ApiException.Conflict("The class of an item cannot be changed. Create a new item instead.");
        var (model, locationId, placement, customJson) = await ValidateAsync(dto, item, ct);
        if (item.GridCol is { } col && item.GridRow is { } row && placement is null && !ItemRules.IsOffFloor(dto.Status)
            && locationId == item.LocationId && (model.Id != item.ModelId || (dto.Size ?? new SizeDto()) != SizeDto.Of(item)))
        {
            // a different model or size can have a bigger footprint: it must still fit where the item stands
            var plan = await floorRules.PlanAsync(locationId, ct);
            await floorRules.CheckAsync(plan, item.Id, item.Name, item.ItemClass, model, dto.Size, col, row, item.RotationDeg, ct);
        }

        await using var tx = await OwnTransactionAsync(ct);
        if (item.ItemClass == ItemClasses.Cabinet)
        {
            var contents = await db.Items.Where(c => c.CabinetId == id).ToListAsync(ct);
            if (contents.Count > 0 && ItemRules.IsOffFloor(dto.Status))
                throw ApiException.Conflict($"{item.Name} still holds {contents.Count} item(s). Move them out before setting it to {dto.Status}.");
            var details = await db.CabinetDetails.FirstOrDefaultAsync(c => c.ItemId == id, ct);
            var newTotal = model.TotalU ?? RackRules.DefaultTotalU;
            if (details is not null && newTotal < details.TotalU)
            {
                var models = await db.Models.AsNoTracking().Where(m => contents.Select(c => c.ModelId).Contains(m.Id)).ToDictionaryAsync(m => m.Id, ct);
                var tooHigh = contents.FirstOrDefault(c => c.UPosition is { } u && u + Math.Max(1, models.GetValueOrDefault(c.ModelId ?? 0)?.RuHeight ?? 1) - 1 > newTotal);
                if (tooHigh is not null) throw ApiException.Conflict($"{tooHigh.Name} sits above U{newTotal}; the new model is too short.");
            }
            if (details is null) db.CabinetDetails.Add(details = new CabinetDetail { ItemId = id });
            details.TotalU = newTotal;
            details.RowId = dto.Cabinet?.RowId; details.MaxWeightKg = dto.Cabinet?.MaxWeightKg; details.PowerLimitKw = dto.Cabinet?.PowerLimitKw;
            foreach (var c in contents) c.LocationId = locationId;           // contents move with their cabinet
        }
        if (ItemRules.HasPowerDetails(item.ItemClass))
        {
            var p = await db.PowerEquipmentDetails.FirstOrDefaultAsync(x => x.ItemId == id, ct);
            var src = ToPower(id, dto.Power ?? new PowerDetailsDto());
            if (p is null) db.PowerEquipmentDetails.Add(src);
            else
            {
                p.RatingKva = src.RatingKva; p.RatingKw = src.RatingKw; p.InputVoltage = src.InputVoltage; p.OutputVoltage = src.OutputVoltage;
                p.Phase = src.Phase; p.RedundancyGroup = src.RedundancyGroup; p.FuelTankL = src.FuelTankL; p.FuelUseLPerKwh = src.FuelUseLPerKwh; p.RatingA = src.RatingA; p.Metered = src.Metered;
            }
        }
        Apply(item, dto, locationId, placement, customJson);
        await db.SaveChangesAsync(ct);
        if (tx is not null) await tx.CommitAsync(ct);
        return await GetAsync(id, ct);
    }

    public async Task DeleteAsync(long id, CancellationToken ct)
    {
        var item = await db.Items.FirstOrDefaultAsync(i => i.Id == id, ct) ?? throw ApiException.NotFound("Item", id);
        if (item.Status == ItemStatuses.Installed)
            throw ApiException.Conflict($"{item.Name} is installed. Set it to archived (or another status) before deleting.");
        var contents = await db.Items.CountAsync(c => c.CabinetId == id, ct);
        if (contents > 0) throw ApiException.Conflict($"{item.Name} holds {contents} item(s). Move or delete them first.");

        var attachments = await db.Attachments.Where(a => a.OwnerType == "item" && a.OwnerId == id).ToListAsync(ct);
        db.Attachments.RemoveRange(attachments);
        db.Items.Remove(item);
        await db.SaveChangesAsync(ct);
        foreach (var a in attachments) files.Delete(a.StoredPath);
    }

    /// <summary>Move an item into, within or out of a cabinet (cabinetId null = take it out).</summary>
    public async Task<ItemDto> SetRackPositionAsync(long id, RackPositionDto dto, CancellationToken ct)
    {
        await positionValidator.EnsureValidAsync(dto, ct);
        var item = await db.Items.FirstOrDefaultAsync(i => i.Id == id, ct) ?? throw ApiException.NotFound("Item", id);
        if (dto.CabinetId is null)
        {
            item.CabinetId = null; item.UPosition = null; item.Face = null; item.Rails = null; item.ZeroUSide = null;
        }
        else
        {
            if (ItemRules.IsOffFloor(item.Status)) throw ApiException.Conflict($"{item.Name} is in {item.Status}. Change its status first.");
            var model = await db.Models.AsNoTracking().FirstOrDefaultAsync(m => m.Id == item.ModelId, ct)
                        ?? throw ApiException.Conflict($"{item.Name} has no model, so it cannot be placed in a rack.");
            var p = await rackRules.CheckAsync(id, model, dto.CabinetId.Value, dto.UPosition, dto.Face, dto.Rails, dto.ZeroUSide, ct);
            item.CabinetId = p.CabinetId; item.LocationId = p.LocationId; item.UPosition = p.UPosition; item.GridCol = null; item.GridRow = null;
            item.Face = p.Face; item.Rails = p.Rails; item.ZeroUSide = p.ZeroUSide;
        }
        await db.SaveChangesAsync(ct);
        return await GetAsync(id, ct);
    }

    // =========================================================== clone / bulk / history
    /// <summary>
    /// Clone ×N as "&lt;name&gt;-copy-n" with status planned, no serial/asset tag/hostname/IP and no unique custom fields.
    /// Copies of rack-mounted items are not mounted; a cabinet cloned with contents keeps their U positions.
    /// </summary>
    public async Task<List<ItemDto>> CloneAsync(long id, CloneDto dto, CancellationToken ct)
    {
        await cloneValidator.EnsureValidAsync(dto, ct);
        var source = await db.Items.AsNoTracking().FirstOrDefaultAsync(i => i.Id == id, ct) ?? throw ApiException.NotFound("Item", id);
        if (dto.WithContents && source.ItemClass != ItemClasses.Cabinet) throw ApiException.Invalid("withContents", "Only racks have contents.");
        var uniqueKeys = (await db.CustomFieldDefs.AsNoTracking().Where(d => d.IsUnique).Select(d => d.Id).ToListAsync(ct))
            .Select(k => k.ToString()).ToHashSet();
        var contents = dto.WithContents ? await db.Items.AsNoTracking().Where(c => c.CabinetId == id).OrderBy(c => c.Id).ToListAsync(ct) : [];

        await using var tx = await OwnTransactionAsync(ct);
        var created = new List<long>();
        for (var n = 0; n < dto.Count; n++)
        {
            var copy = await CopyItemAsync(source, source.LocationId, cabinetId: null, uniqueKeys, ct);
            foreach (var child in contents)
            {
                var c = await CopyItemAsync(child, source.LocationId, copy.Id, uniqueKeys, ct);
                c.UPosition = child.UPosition; c.Face = child.Face; c.Rails = child.Rails; c.ZeroUSide = child.ZeroUSide;
            }
            await db.SaveChangesAsync(ct);
            created.Add(copy.Id);
        }
        if (tx is not null) await tx.CommitAsync(ct);

        var result = new List<ItemDto>();
        foreach (var newId in created) result.Add(await GetAsync(newId, ct));
        return result;
    }

    private async Task<Item> CopyItemAsync(Item s, long locationId, long? cabinetId, HashSet<string> uniqueKeys, CancellationToken ct)
    {
        var custom = JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(s.CustomFields) ?? [];
        foreach (var k in uniqueKeys) custom.Remove(k);
        var copy = new Item
        {
            Name = await NextCopyNameAsync(s.Name, locationId, ct), Alias = s.Alias, ItemClass = s.ItemClass, ModelId = s.ModelId,
            LocationId = locationId, CabinetId = cabinetId, SensorPosition = s.SensorPosition, RotationDeg = s.RotationDeg,
            Function = s.Function, Owner = s.Owner, Department = s.Department, Customer = s.Customer, BudgetedW = s.BudgetedW,
            Status = ItemStatuses.Planned, PoNo = s.PoNo, PurchaseDate = s.PurchaseDate, WarrantyExpiry = s.WarrantyExpiry,
            Vendor = s.Vendor, CustomFields = JsonSerializer.Serialize(custom), WidthMm = s.WidthMm, DepthMm = s.DepthMm, HeightMm = s.HeightMm,
        };
        db.Items.Add(copy);
        await db.SaveChangesAsync(ct);

        if (await db.CabinetDetails.AsNoTracking().FirstOrDefaultAsync(c => c.ItemId == s.Id, ct) is { } cab)
            db.CabinetDetails.Add(new CabinetDetail { ItemId = copy.Id, TotalU = cab.TotalU, RowId = cab.RowId, MaxWeightKg = cab.MaxWeightKg, PowerLimitKw = cab.PowerLimitKw });
        if (await db.PowerEquipmentDetails.AsNoTracking().FirstOrDefaultAsync(p => p.ItemId == s.Id, ct) is { } p)
        {
            p.ItemId = copy.Id; p.CreatedAt = default; p.UpdatedAt = null;
            db.PowerEquipmentDetails.Add(p);
        }
        var ports = await db.PowerPorts.AsNoTracking().Where(x => x.ItemId == s.Id).ToListAsync(ct);
        db.PowerPorts.AddRange(ports.Select(x => new PowerPort { ItemId = copy.Id, Name = x.Name, PortIndex = x.PortIndex, Kind = x.Kind, Connector = x.Connector, BudgetedW = x.BudgetedW }));
        return copy;
    }

    private async Task<string> NextCopyNameAsync(string name, long locationId, CancellationToken ct)
    {
        var prefix = name + "-copy-";
        var taken = (await db.Items.AsNoTracking().Where(i => i.LocationId == locationId && i.Name.StartsWith(prefix)).Select(i => i.Name).ToListAsync(ct))
            .Concat(db.Items.Local.Where(i => i.LocationId == locationId).Select(i => i.Name)).ToHashSet(StringComparer.OrdinalIgnoreCase);
        for (var n = 1; ; n++)
            if (!taken.Contains(prefix + n)) return prefix + n;
    }

    /// <summary>All-or-nothing change of a few fields on many items.</summary>
    public async Task<BulkResultDto> BulkPatchAsync(BulkPatchDto dto, CancellationToken ct)
    {
        await bulkValidator.EnsureValidAsync(dto, ct);
        var ids = dto.Ids.Distinct().ToList();
        var items = await db.Items.Where(i => ids.Contains(i.Id)).ToListAsync(ct);
        var missing = ids.Except(items.Select(i => i.Id)).ToList();
        if (missing.Count > 0) throw ApiException.Invalid("ids", $"Items not found: {string.Join(", ", missing)}.");
        var c = dto.Changes;
        if (c.Status is { } status && ItemRules.IsOffFloor(status))
        {
            var withContents = await db.Items.Where(x => x.CabinetId != null && ids.Contains(x.CabinetId.Value)).Select(x => x.CabinetId).Distinct().ToListAsync(ct);
            if (withContents.Count > 0)
                throw ApiException.Conflict($"{items.First(i => i.Id == withContents[0]).Name} still holds items. Empty it before setting it to {status}.");
        }
        foreach (var i in items)
        {
            if (c.Status is not null)
            {
                i.Status = c.Status;
                if (ItemRules.IsOffFloor(c.Status)) { Unmount(i); i.GridCol = null; i.GridRow = null; }
            }
            if (c.Owner is not null) i.Owner = Clean(c.Owner);
            if (c.Department is not null) i.Department = Clean(c.Department);
            if (c.Customer is not null) i.Customer = Clean(c.Customer);
            if (c.Function is not null) i.Function = Clean(c.Function);
            if (c.Vendor is not null) i.Vendor = Clean(c.Vendor);
        }
        await db.SaveChangesAsync(ct);
        return new BulkResultDto(items.Count);
    }

    /// <summary>Change history of an item (its own fields, cabinet and power details), newest first.</summary>
    public async Task<PagedResult<HistoryEntryDto>> HistoryAsync(long id, PageRequest page, CancellationToken ct)
    {
        if (!await db.Items.AnyAsync(i => i.Id == id, ct)) throw ApiException.NotFound("Item", id);
        var key = id.ToString();
        var q = db.AuditLogs.AsNoTracking()
            .Where(a => a.EntityId == key && (a.EntityType == "items" || a.EntityType == "cabinet_details" || a.EntityType == "power_equipment_details"))
            .OrderByDescending(a => a.Ts).ThenByDescending(a => a.Id);
        var total = await q.CountAsync(ct);
        var rows = await q.Skip((page.SafePage - 1) * page.SafePageSize).Take(page.SafePageSize)
            .Select(a => new HistoryEntryDto(a.Ts, a.Username, a.Action, a.EntityType, a.Field, a.OldValue, a.NewValue)).ToListAsync(ct);
        return new PagedResult<HistoryEntryDto>(rows, total, page.SafePage, page.SafePageSize);
    }

    // =========================================================== rules
    private async Task<(ItemModel Model, long LocationId, RackRules.Placement? Placement, string CustomJson)> ValidateAsync(
        ItemWriteDto dto, Item? current, CancellationToken ct)
    {
        await validator.EnsureValidAsync(dto, ct);
        var model = await db.Models.AsNoTracking().FirstOrDefaultAsync(m => m.Id == dto.ModelId, ct)
                    ?? throw ApiException.Invalid("modelId", $"Model {dto.ModelId} does not exist.");
        if (model.ItemClass != dto.ItemClass)
            throw ApiException.Invalid("modelId", $"{model.Name} is a {model.ItemClass} model, not {dto.ItemClass}.");

        RackRules.Placement? placement = null;
        long locationId;
        if (dto.CabinetId is { } cabinetId && !ItemRules.IsOffFloor(dto.Status))
        {
            placement = await rackRules.CheckAsync(current?.Id, model, cabinetId, dto.UPosition, dto.Face, dto.Rails, dto.ZeroUSide, ct);
            locationId = placement.LocationId;
        }
        else
        {
            if (dto.CabinetId is not null && dto.LocationId is null)
                locationId = await db.Items.Where(c => c.Id == dto.CabinetId).Select(c => (long?)c.LocationId).FirstOrDefaultAsync(ct)
                             ?? throw ApiException.Invalid("cabinetId", $"Rack {dto.CabinetId} does not exist.");
            else locationId = dto.LocationId ?? throw ApiException.Invalid("locationId", "Location is required.");
            var loc = await db.Locations.AsNoTracking().FirstOrDefaultAsync(l => l.Id == locationId, ct)
                      ?? throw ApiException.Invalid("locationId", $"Location {locationId} does not exist.");
            if (!loc.CanContainAssets) throw ApiException.Invalid("locationId", $"{loc.Name} cannot contain assets. Pick a room.");
        }

        var name = dto.Name.Trim();
        if (await db.Items.AnyAsync(i => i.LocationId == locationId && i.Name.ToLower() == name.ToLower() && i.Id != (current == null ? 0 : current.Id), ct))
            throw ApiException.Conflict($"An item named {name} already exists in this location.");

        if (Clean(dto.AssetTag)?.ToLower() is { } tag)
        {
            var currentId = current?.Id ?? 0;
            var holder = await db.Items.AsNoTracking().Where(i => i.AssetTag != null && i.AssetTag.ToLower() == tag && i.Id != currentId)
                .Select(i => new { i.Name, i.LocationId }).FirstOrDefaultAsync(ct);
            if (holder is not null)
            {
                var allowed = await scope.AllowedAsync(ct);
                var who = allowed is null || allowed.Contains(holder.LocationId) ? holder.Name : "another asset";
                throw ApiException.Invalid("assetTag", $"Asset tag {dto.AssetTag!.Trim()} is already used by {who}.");
            }
        }

        if (dto.Cabinet?.RowId is { } rowId && !await db.Rows.AnyAsync(r => r.Id == rowId && r.RoomId == locationId, ct))
            throw ApiException.Invalid("cabinet.rowId", "The row must belong to the rack's room.");

        var required = await db.RequiredFields.AsNoTracking().Where(r => r.ItemClass == dto.ItemClass).Select(r => r.FieldName).ToListAsync(ct);
        var missing = required.Where(f => ItemRules.RequirableFields.TryGetValue(f, out var get) && IsBlank(get(dto))).ToList();
        if (missing.Count > 0)
            throw ApiException.Invalid(missing.ToDictionary(f => ToCamel(f), f => new[] { $"{ItemRules.FieldLabel(f)} is required for {(dto.ItemClass == ItemClasses.Cabinet ? "rack" : dto.ItemClass.Replace('_', ' '))} items." }));

        var customJson = await customFields.ValidateAsync(dto.ItemClass, dto.CustomFields, current?.Id, ct);
        return (model, locationId, placement, customJson);
    }

    private static void Apply(Item i, ItemWriteDto d, long locationId, RackRules.Placement? p, string customJson)
    {
        // leaving the floor: into a rack, into storage/archive, or to another room
        if (p is not null || ItemRules.IsOffFloor(d.Status) || (i.Id != 0 && i.LocationId != locationId)) { i.GridCol = null; i.GridRow = null; }
        i.Name = d.Name.Trim(); i.Alias = Clean(d.Alias); i.ItemClass = d.ItemClass; i.ModelId = d.ModelId; i.LocationId = locationId;
        i.SensorPosition = d.SensorPosition; i.SerialNo = Clean(d.SerialNo); i.AssetTag = Clean(d.AssetTag); i.Function = Clean(d.Function);
        i.Owner = Clean(d.Owner); i.Department = Clean(d.Department); i.Customer = Clean(d.Customer); i.Hostname = Clean(d.Hostname);
        i.MgmtIp = Clean(d.MgmtIp); i.BudgetedW = d.BudgetedW; i.Status = d.Status; i.PoNo = Clean(d.PoNo); i.PurchaseDate = d.PurchaseDate;
        i.InstallDate = d.InstallDate; i.WarrantyExpiry = d.WarrantyExpiry; i.Vendor = Clean(d.Vendor); i.Notes = Clean(d.Notes); i.CustomFields = customJson;
        i.WidthMm = d.Size?.WidthMm; i.DepthMm = d.Size?.DepthMm; i.HeightMm = d.Size?.HeightMm;
        if (p is null) Unmount(i);
        else { i.CabinetId = p.CabinetId; i.UPosition = p.UPosition; i.Face = p.Face; i.Rails = p.Rails; i.ZeroUSide = p.ZeroUSide; }
    }

    private static void Unmount(Item i) { i.CabinetId = null; i.UPosition = null; i.Face = null; i.Rails = null; i.ZeroUSide = null; }

    private static PowerEquipmentDetail ToPower(long itemId, PowerDetailsDto d) => new()
    {
        ItemId = itemId, RatingKva = d.RatingKva, RatingKw = d.RatingKw, InputVoltage = d.InputVoltage, OutputVoltage = d.OutputVoltage,
        Phase = d.Phase, RedundancyGroup = Clean(d.RedundancyGroup), FuelTankL = d.FuelTankL, FuelUseLPerKwh = d.FuelUseLPerKwh, RatingA = d.RatingA, Metered = d.Metered,
    };

    /// <summary>A transaction of our own unless the caller (e.g. import) already started one.</summary>
    private async Task<IDbContextTransaction?> OwnTransactionAsync(CancellationToken ct) =>
        db.Database.CurrentTransaction is null ? await db.Database.BeginTransactionAsync(ct) : null;

    private static string? Clean(string? s) => string.IsNullOrWhiteSpace(s) ? null : s.Trim();
    private static bool IsBlank(object? v) => v is null || v is string s && string.IsNullOrWhiteSpace(s);
    private static string ToCamel(string snake) => string.Concat(snake.Split('_').Select((p, n) => n == 0 ? p : char.ToUpperInvariant(p[0]) + p[1..]));
}
