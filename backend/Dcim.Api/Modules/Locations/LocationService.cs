using Dcim.Api.Common;
using Dcim.Api.Common.Errors;
using Dcim.Api.Database;
using Dcim.Api.Database.Entities;
using FluentValidation;
using Microsoft.EntityFrameworkCore;

namespace Dcim.Api.Modules.Locations;

public sealed class LocationService(DcimDbContext db, IValidator<LocationWriteDto> validator, IValidator<RowWriteDto> rowValidator,
    Dcim.Api.Common.Security.LocationScope scope, Dcim.Api.Modules.FloorPlans.FloorPlanRules planRules)
{
    /// <summary>Locations the user may see plus the parents above them (so the tree and paths stay whole); null = all.</summary>
    private async Task<HashSet<long>?> VisibleAsync(CancellationToken ct)
    {
        var allowed = await scope.AllowedAsync(ct);
        if (allowed is null) return null;
        var parents = await db.Locations.AsNoTracking().ToDictionaryAsync(l => l.Id, l => l.ParentId, ct);
        var visible = new HashSet<long>(allowed);
        foreach (var id in allowed)
            for (var p = parents.GetValueOrDefault(id); p is { } pid && visible.Add(pid); p = parents.GetValueOrDefault(pid)) { }
        return visible;
    }

    public async Task<List<LocationTreeNode>> TreeAsync(CancellationToken ct)
    {
        var visible = await VisibleAsync(ct);
        var all = (await db.Locations.AsNoTracking().OrderBy(l => l.Name).ToListAsync(ct)).Where(l => visible is null || visible.Contains(l.Id)).ToList();
        var counts = await ItemCountsAsync(ct);
        var racks = await db.Items.AsNoTracking().Where(i => i.ItemClass == ItemClasses.Cabinet).GroupBy(i => i.LocationId)
            .Select(g => new { g.Key, Count = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.Count, ct);
        var byParent = all.ToLookup(l => l.ParentId);
        List<LocationTreeNode> Build(long? parentId) => byParent[parentId]
            .Select(l => new LocationTreeNode(l.Id, l.Code, l.Name, l.Level, l.SpaceType, l.CanContainAssets, l.Status,
                counts.GetValueOrDefault(l.Id), racks.GetValueOrDefault(l.Id), Build(l.Id)))
            .ToList();
        return Build(null);
    }

    public async Task<List<LocationDto>> ListAsync(long? parentId, string? level, string? search, CancellationToken ct)
    {
        var q = db.Locations.AsNoTracking();
        if (parentId is not null) q = q.Where(l => l.ParentId == parentId);
        if (!string.IsNullOrWhiteSpace(level)) q = q.Where(l => l.Level == level);
        if (!string.IsNullOrWhiteSpace(search)) q = q.Where(l => EF.Functions.ILike(l.Name, $"%{search}%") || EF.Functions.ILike(l.Code, $"%{search}%"));
        var visible = await VisibleAsync(ct);
        var list = (await q.OrderBy(l => l.Name).ToListAsync(ct)).Where(l => visible is null || visible.Contains(l.Id)).ToList();
        return await ToDtosAsync(list, ct);
    }

    public async Task<LocationDto> GetAsync(long id, CancellationToken ct)
    {
        var l = await db.Locations.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw ApiException.NotFound("Location", id);
        if (await VisibleAsync(ct) is { } visible && !visible.Contains(id)) throw ApiException.NotFound("Location", id);
        return (await ToDtosAsync([l], ct))[0];
    }

    public async Task<LocationDto> CreateAsync(LocationWriteDto dto, CancellationToken ct)
    {
        await validator.EnsureValidAsync(dto, ct);
        await CheckRulesAsync(null, dto, ct);
        var l = new Location();
        Apply(l, dto);
        db.Locations.Add(l);
        await db.SaveChangesAsync(ct);
        if (await SyncFloorPlanAsync(l.Id, dto, ct)) await db.SaveChangesAsync(ct);
        return await GetAsync(l.Id, ct);
    }

    public async Task<LocationDto> UpdateAsync(long id, LocationWriteDto dto, CancellationToken ct)
    {
        await validator.EnsureValidAsync(dto, ct);
        var l = await db.Locations.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw ApiException.NotFound("Location", id);
        await CheckRulesAsync(l, dto, ct);
        await SyncFloorPlanAsync(id, dto, ct);   // before the room changes: a refused size leaves both as they were
        Apply(l, dto);
        await db.SaveChangesAsync(ct);
        return await GetAsync(id, ct);
    }

    /// <summary>Blocked if the location has children or any item that is not "planned"; planned items are removed with it.</summary>
    public async Task DeleteAsync(long id, CancellationToken ct)
    {
        var l = await db.Locations.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw ApiException.NotFound("Location", id);
        if (await db.Locations.AnyAsync(x => x.ParentId == id, ct))
            throw ApiException.Conflict($"{l.Name} has child locations. Delete or move them first.");
        var items = await db.Items.Where(i => i.LocationId == id).ToListAsync(ct);
        var notPlanned = items.Count(i => i.Status != ItemStatuses.Planned);
        if (notPlanned > 0)
            throw ApiException.Conflict($"{l.Name} holds {notPlanned} item(s) that are not planned. Move or archive them first.");

        await using var tx = await db.Database.BeginTransactionAsync(ct);
        // Children first (rack contents before their cabinets).
        foreach (var item in items.OrderBy(i => i.ItemClass == ItemClasses.Cabinet ? 1 : 0)) db.Items.Remove(item);
        await db.SaveChangesAsync(ct);
        db.Rows.RemoveRange(await db.Rows.Where(r => r.RoomId == id).ToListAsync(ct));
        db.Locations.Remove(l);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }

    // ---- rows ----
    public async Task<List<RowDto>> RowsAsync(long roomId, CancellationToken ct)
    {
        await RequireRoomAsync(roomId, ct);
        return await db.Rows.AsNoTracking().Where(r => r.RoomId == roomId).OrderBy(r => r.Name)
            .Select(r => new RowDto(r.Id, r.RoomId, r.Name, r.AisleType, db.CabinetDetails.Count(c => c.RowId == r.Id)))
            .ToListAsync(ct);
    }

    public async Task<RowDto> CreateRowAsync(long roomId, RowWriteDto dto, CancellationToken ct)
    {
        await rowValidator.EnsureValidAsync(dto, ct);
        await RequireRoomAsync(roomId, ct);
        if (await db.Rows.AnyAsync(r => r.RoomId == roomId && r.Name == dto.Name, ct))
            throw ApiException.Conflict($"Row {dto.Name} already exists in this room.");
        var row = new Row { RoomId = roomId, Name = dto.Name.Trim(), AisleType = dto.AisleType };
        db.Rows.Add(row);
        await db.SaveChangesAsync(ct);
        return new RowDto(row.Id, roomId, row.Name, row.AisleType, 0);
    }

    public async Task<RowDto> UpdateRowAsync(long rowId, RowWriteDto dto, CancellationToken ct)
    {
        await rowValidator.EnsureValidAsync(dto, ct);
        var row = await db.Rows.FirstOrDefaultAsync(r => r.Id == rowId, ct) ?? throw ApiException.NotFound("Row", rowId);
        if (await db.Rows.AnyAsync(r => r.RoomId == row.RoomId && r.Name == dto.Name && r.Id != rowId, ct))
            throw ApiException.Conflict($"Row {dto.Name} already exists in this room.");
        row.Name = dto.Name.Trim();
        row.AisleType = dto.AisleType;
        await db.SaveChangesAsync(ct);
        return new RowDto(row.Id, row.RoomId, row.Name, row.AisleType, await db.CabinetDetails.CountAsync(c => c.RowId == rowId, ct));
    }

    public async Task DeleteRowAsync(long rowId, CancellationToken ct)
    {
        var row = await db.Rows.FirstOrDefaultAsync(r => r.Id == rowId, ct) ?? throw ApiException.NotFound("Row", rowId);
        db.Rows.Remove(row);   // cabinet_details.row_id is set to null by the database
        await db.SaveChangesAsync(ct);
    }

    // ---- rules ----
    private async Task CheckRulesAsync(Location? current, LocationWriteDto dto, CancellationToken ct)
    {
        var id = current?.Id ?? 0;
        if (dto.ParentId is { } parentId)
        {
            var parent = await db.Locations.AsNoTracking().FirstOrDefaultAsync(p => p.Id == parentId, ct)
                         ?? throw ApiException.Invalid("parentId", $"Parent location {parentId} does not exist.");
            if (LocationLevels.Rank(parent.Level) >= LocationLevels.Rank(dto.Level))
                throw ApiException.Invalid("level", $"A {dto.Level} cannot be placed under a {parent.Level}.");
            if (parent.CanContainAssets)
                throw ApiException.Conflict($"{parent.Name} can contain assets, so it cannot have child locations. Turn that off first.");
            if (current is not null)
            {
                var index = await LocationIndex.LoadAsync(db, ct);
                if (index.SelfAndDescendants(current.Id).Contains(parentId))
                    throw ApiException.Invalid("parentId", "A location cannot be moved under itself or one of its children.");
            }
        }
        if (await db.Locations.AnyAsync(l => l.Name == dto.Name && l.Id != id, ct))
            throw ApiException.Conflict($"A location named {dto.Name} already exists.");
        if (await db.Locations.AnyAsync(l => l.ParentId == dto.ParentId && l.Code == dto.Code && l.Id != id, ct))
            throw ApiException.Conflict($"Code {dto.Code} is already used under the same parent.");
        if (dto.CanContainAssets && current is not null && await db.Locations.AnyAsync(l => l.ParentId == current.Id, ct))
            throw ApiException.Conflict($"{current.Name} has child locations, so it cannot contain assets.");
        if (!dto.CanContainAssets && current is not null && await db.Items.AnyAsync(i => i.LocationId == current.Id, ct))
            throw ApiException.Conflict($"{current.Name} holds items, so it must keep 'can contain assets' on.");
    }

    /// <summary>
    /// Keeps a room's floor plan in step with the size typed on the room, which the validator requires. A room gets its plan when it
    /// is first saved, with 0.6 m tiles (1.5 m when the room is too big for that many); later the plan follows the room's size,
    /// refused when a placed object would end up outside the room.
    /// Returns true when there is a change to save.
    /// </summary>
    private async Task<bool> SyncFloorPlanAsync(long roomId, LocationWriteDto dto, CancellationToken ct)
    {
        if (dto.Level != "room" || dto.LengthM is not { } length || dto.WidthM is not { } width) return false;
        var plan = await db.FloorPlans.FirstOrDefaultAsync(p => p.RoomId == roomId, ct);
        if (plan is null)
        {
            var made = new FloorPlan { RoomId = roomId, LengthM = length, WidthM = width };
            if (!Dcim.Api.Modules.FloorPlans.FloorPlanRules.SizeFits(length, width, made.TileSizeM)) made.TileSizeM = 1.5;
            db.FloorPlans.Add(made);
            return true;
        }
        if (plan.LengthM == length && plan.WidthM == width) return false;
        if (!Dcim.Api.Modules.FloorPlans.FloorPlanRules.SizeFits(length, width, plan.TileSizeM))
            throw ApiException.Invalid("lengthM", $"With {plan.TileSizeM} m tiles the room must be 1 to 500 m a side and at most {Dcim.Api.Modules.FloorPlans.FloorPlanWriteValidator.MaxTiles} tiles a side.");
        await planRules.CheckResizeAsync(roomId, length, width, plan.TileSizeM, plan.OriginCorner, ct);
        plan.LengthM = length; plan.WidthM = width;
        plan.VentTiles = FloorPlans.FloorPlanGeometry.InsideOnly(plan.VentTiles, FloorPlans.FloorPlanGeometry.GridCount(length, plan.TileSizeM), FloorPlans.FloorPlanGeometry.GridCount(width, plan.TileSizeM));
        return true;
    }

    private async Task RequireRoomAsync(long roomId, CancellationToken ct)
    {
        var level = await db.Locations.Where(l => l.Id == roomId).Select(l => l.Level).FirstOrDefaultAsync(ct)
                    ?? throw ApiException.NotFound("Location", roomId);
        if (level != "room") throw ApiException.Invalid("roomId", "Rows can only be added to a room.");
    }

    private static void Apply(Location l, LocationWriteDto d)
    {
        l.Code = d.Code.Trim(); l.Name = d.Name.Trim(); l.Level = d.Level; l.ParentId = d.ParentId;
        l.SpaceType = d.SpaceType; l.CanContainAssets = d.CanContainAssets; l.Timezone = d.Timezone; l.Status = d.Status;
        l.Country = d.Country; l.Street = d.Street; l.City = d.City; l.State = d.State; l.PostalCode = d.PostalCode;
        l.Latitude = d.Latitude; l.Longitude = d.Longitude; l.AreaM2 = d.AreaM2; l.LengthM = d.LengthM; l.WidthM = d.WidthM;
        l.RaisedFloorHeightM = d.RaisedFloorHeightM; l.PowerCapacityKw = d.PowerCapacityKw; l.CoolingCapacityKw = d.CoolingCapacityKw;
    }

    private async Task<Dictionary<long, int>> ItemCountsAsync(CancellationToken ct) =>
        await db.Items.AsNoTracking().GroupBy(i => i.LocationId).Select(g => new { g.Key, Count = g.Count() })
            .ToDictionaryAsync(x => x.Key, x => x.Count, ct);

    private async Task<List<LocationDto>> ToDtosAsync(List<Location> list, CancellationToken ct)
    {
        var index = await LocationIndex.LoadAsync(db, ct);
        var counts = await ItemCountsAsync(ct);
        var ids = list.Select(l => l.Id).ToList();
        var childCounts = await db.Locations.AsNoTracking().Where(l => l.ParentId != null && ids.Contains(l.ParentId.Value))
            .GroupBy(l => l.ParentId!.Value).Select(g => new { g.Key, Count = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.Count, ct);
        return list.Select(l => new LocationDto(l.Id, l.Code, l.Name, l.Level, l.ParentId, index.Path(l.Id), l.SpaceType,
            l.CanContainAssets, l.Timezone, l.Status, l.Country, l.Street, l.City, l.State, l.PostalCode, l.Latitude, l.Longitude,
            l.AreaM2, l.LengthM, l.WidthM, l.RaisedFloorHeightM, l.PowerCapacityKw, l.CoolingCapacityKw,
            childCounts.GetValueOrDefault(l.Id), counts.GetValueOrDefault(l.Id))).ToList();
    }
}
