using Dcim.Api.Common.Errors;
using Dcim.Api.Database;
using Dcim.Api.Database.Entities;
using Microsoft.EntityFrameworkCore;

namespace Dcim.Api.Modules.FloorPlans;

/// <summary>
/// Where an object may stand on a floor plan (plan steps 3.3 and 7.8): only racks and floor equipment (and room sensors),
/// one placement per item, footprint inside the room, no two objects on the same tile. Sensors take no tiles.
/// </summary>
public sealed class FloorPlanRules(DcimDbContext db)
{
    public record PlacedObject(long Id, string Name, string ItemClass, long? ModelId, int GridCol, int GridRow, int RotationDeg);

    public async Task<FloorPlan> PlanAsync(long roomId, CancellationToken ct)
    {
        var plan = await db.FloorPlans.AsNoTracking().FirstOrDefaultAsync(p => p.RoomId == roomId, ct);
        if (plan is not null) return plan;
        var room = await db.Locations.AsNoTracking().Where(l => l.Id == roomId).Select(l => l.Name).FirstOrDefaultAsync(ct)
                   ?? throw ApiException.NotFound("Room", roomId);
        throw new ApiException(404, "Floor plan not set up", $"{room} has no floor plan yet. Set its size in Settings › Floor plan first.");
    }

    /// <summary>Checks a placement and returns the footprint rectangle; throws 400/409 with a clear message.</summary>
    public async Task<TileRect> CheckAsync(FloorPlan plan, long? itemId, string itemName, string itemClass, ItemModel? model,
        int col, int row, int rotationDeg, CancellationToken ct)
    {
        if (!FloorPlanGeometry.IsPlaceable(itemClass))
            throw ApiException.Invalid("itemId", $"{itemName} is a {itemClass.Replace('_', ' ')}. Only racks, UPS, floor PDUs, CRACs, generators and room sensors go on the floor plan.");
        if (rotationDeg is not (0 or 90 or 180 or 270)) throw ApiException.Invalid("rotationDeg", "Rotation must be 0, 90, 180 or 270.");

        var cols = FloorPlanGeometry.GridCount(plan.LengthM, plan.TileSizeM);
        var rows = FloorPlanGeometry.GridCount(plan.WidthM, plan.TileSizeM);
        var (fc, fr) = FloorPlanGeometry.Footprint(itemClass, model, plan.TileSizeM, rotationDeg);
        var rect = new TileRect(col, row, fc, fr);
        if (!rect.Inside(cols, rows))
            throw ApiException.Conflict($"{itemName} needs {fc} × {fr} tiles and would leave the room at that position (the grid is {cols} × {rows}).");
        if (!FloorPlanGeometry.TakesTiles(itemClass)) return rect;

        foreach (var o in await PlacedAsync(plan.RoomId, itemId, ct))
        {
            if (!FloorPlanGeometry.TakesTiles(o.Obj.ItemClass)) continue;
            if (o.Box.Overlaps(rect))
                throw ApiException.Conflict($"{FloorPlanGeometry.RangeLabel(rect, cols, rows, plan.OriginCorner)} is taken: it overlaps {o.Obj.Name} " +
                                            $"({FloorPlanGeometry.RangeLabel(o.Box, cols, rows, plan.OriginCorner)}).");
        }
        return rect;
    }

    /// <summary>Every object placed on the room's grid (not mounted in a rack), with its footprint for the given plan.</summary>
    public async Task<List<(PlacedObject Obj, TileRect Box)>> PlacedAsync(long roomId, long? exceptItemId, CancellationToken ct, FloorPlan? plan = null)
    {
        plan ??= await PlanAsync(roomId, ct);
        var placed = await (from i in db.Items.AsNoTracking()
                            where i.LocationId == roomId && i.CabinetId == null && i.GridCol != null && i.GridRow != null && i.Id != (exceptItemId ?? 0)
                            select new PlacedObject(i.Id, i.Name, i.ItemClass, i.ModelId, i.GridCol!.Value, i.GridRow!.Value, i.RotationDeg)).ToListAsync(ct);
        var modelIds = placed.Where(p => p.ModelId != null).Select(p => p.ModelId!.Value).Distinct().ToList();
        var models = await db.Models.AsNoTracking().Where(m => modelIds.Contains(m.Id)).ToDictionaryAsync(m => m.Id, ct);
        return placed.Select(p =>
        {
            var (c, r) = FloorPlanGeometry.Footprint(p.ItemClass, p.ModelId is { } id ? models.GetValueOrDefault(id) : null, plan.TileSizeM, p.RotationDeg);
            return (p, new TileRect(p.GridCol, p.GridRow, c, r));
        }).ToList();
    }
}
