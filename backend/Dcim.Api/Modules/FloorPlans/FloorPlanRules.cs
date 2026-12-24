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
    public record PlacedObject(long Id, string Name, string ItemClass, long? ModelId, double GridCol, double GridRow, int RotationDeg, SizeDto Size);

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
        SizeDto? own, double col, double row, int rotationDeg, CancellationToken ct)
    {
        if (!FloorPlanGeometry.IsPlaceable(itemClass))
            throw ApiException.Invalid("itemId", $"{itemName} is a {itemClass.Replace('_', ' ')}. Only racks, UPS, floor PDUs, CRACs, generators and room sensors go on the floor plan.");
        if (rotationDeg is not (0 or 90 or 180 or 270)) throw ApiException.Invalid("rotationDeg", "Rotation must be 0, 90, 180 or 270.");

        var cols = FloorPlanGeometry.GridCount(plan.LengthM, plan.TileSizeM);
        var rows = FloorPlanGeometry.GridCount(plan.WidthM, plan.TileSizeM);
        var (fc, fr) = FloorPlanGeometry.Footprint(itemClass, model, plan.TileSizeM, rotationDeg, own);
        var rect = new TileRect(col, row, fc, fr);
        if (!rect.Inside(cols, rows))
        {
            var (w, d) = FloorPlanGeometry.SizeMm(itemClass, model, own);
            throw ApiException.Conflict($"{itemName} is {w} × {d} mm and would leave the room at that position.");
        }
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

    /// <summary>Refused if the new size or tile would leave a placed object outside the room or on top of another.</summary>
    public async Task CheckResizeAsync(long roomId, double lengthM, double widthM, double tileSizeM, string originCorner, CancellationToken ct)
    {
        var next = new FloorPlan { RoomId = roomId, LengthM = lengthM, WidthM = widthM, TileSizeM = tileSizeM, OriginCorner = originCorner };
        var placed = await PlacedAsync(roomId, null, ct, next);
        var cols = FloorPlanGeometry.GridCount(lengthM, tileSizeM);
        var rows = FloorPlanGeometry.GridCount(widthM, tileSizeM);
        var outside = placed.Where(p => !p.Box.Inside(cols, rows)).Select(p => p.Obj.Name).ToList();
        if (outside.Count > 0)
            throw ApiException.Conflict($"The new size would leave {string.Join(", ", outside.Take(5))}{(outside.Count > 5 ? $" and {outside.Count - 5} more" : "")} outside the room. Move them first.");
        var cut = await (from a in db.FloorAreas join p in db.FloorPlans on a.FloorPlanId equals p.Id
                         where p.RoomId == roomId && (a.LeftM + a.LengthM > lengthM + FloorAreaService.ToleranceM || a.TopM + a.WidthM > widthM + FloorAreaService.ToleranceM)
                         orderby a.Id select a.Name).ToListAsync(ct);
        if (cut.Count > 0) throw ApiException.Conflict($"The new size would cut off {string.Join(", ", cut)}. Make these areas smaller on the floor map first.");
        var solid = placed.Where(p => FloorPlanGeometry.TakesTiles(p.Obj.ItemClass)).ToList();
        for (var a = 0; a < solid.Count; a++)
            for (var b = a + 1; b < solid.Count; b++)
                if (solid[a].Box.Overlaps(solid[b].Box))
                    throw ApiException.Conflict($"With {tileSizeM} m tiles {solid[a].Obj.Name} and {solid[b].Obj.Name} would overlap. Move one of them first.");
    }

    /// <summary>Refused if a new size of a model would push one of its placed assets out of a room or onto another. Assets with their own size keep it.</summary>
    public async Task CheckModelSizeAsync(ItemModel model, CancellationToken ct)
    {
        var rooms = await db.Items.Where(i => i.ModelId == model.Id && i.CabinetId == null && i.GridCol != null).Select(i => i.LocationId).Distinct().ToListAsync(ct);
        foreach (var roomId in rooms)
        {
            var plan = await PlanAsync(roomId, ct);
            var placed = (await PlacedAsync(roomId, null, ct, plan, model)).Where(p => FloorPlanGeometry.TakesTiles(p.Obj.ItemClass)).ToList();
            var cols = FloorPlanGeometry.GridCount(plan.LengthM, plan.TileSizeM);
            var rows = FloorPlanGeometry.GridCount(plan.WidthM, plan.TileSizeM);
            foreach (var p in placed.Where(p => p.Obj.ModelId == model.Id))
            {
                if (!p.Box.Inside(cols, rows)) throw ApiException.Conflict($"With this size {p.Obj.Name} would leave its room. Move it on the floor map first.");
                var other = placed.Where(o => o.Obj.Id != p.Obj.Id && o.Box.Overlaps(p.Box)).Select(o => o.Obj.Name).FirstOrDefault();
                if (other is not null) throw ApiException.Conflict($"With this size {p.Obj.Name} and {other} would overlap. Move them apart on the floor map first.");
            }
        }
    }

    /// <summary>Whether a room of this size can carry a grid of these tiles: 1–500 m a side and no more tiles a side than the plan allows.</summary>
    public static bool SizeFits(double lengthM, double widthM, double tileSizeM) =>
        lengthM is >= 1 and <= 500 && widthM is >= 1 and <= 500 &&
        FloorPlanGeometry.GridCount(lengthM, tileSizeM) <= FloorPlanWriteValidator.MaxTiles && FloorPlanGeometry.GridCount(widthM, tileSizeM) <= FloorPlanWriteValidator.MaxTiles;

    /// <summary>Every object placed on the room's grid (not mounted in a rack), with its footprint for the given plan; <paramref name="changed"/> stands in for the stored model.</summary>
    public async Task<List<(PlacedObject Obj, TileRect Box)>> PlacedAsync(long roomId, long? exceptItemId, CancellationToken ct, FloorPlan? plan = null,
        ItemModel? changed = null)
    {
        plan ??= await PlanAsync(roomId, ct);
        var placed = await (from i in db.Items.AsNoTracking()
                            where i.LocationId == roomId && i.CabinetId == null && i.GridCol != null && i.GridRow != null && i.Id != (exceptItemId ?? 0)
                            select new PlacedObject(i.Id, i.Name, i.ItemClass, i.ModelId, i.GridCol!.Value, i.GridRow!.Value, i.RotationDeg,
                                new SizeDto(i.WidthMm, i.DepthMm, i.HeightMm))).ToListAsync(ct);
        var modelIds = placed.Where(p => p.ModelId != null).Select(p => p.ModelId!.Value).Distinct().ToList();
        var models = await db.Models.AsNoTracking().Where(m => modelIds.Contains(m.Id)).ToDictionaryAsync(m => m.Id, ct);
        if (changed is not null) models[changed.Id] = changed;
        return placed.Select(p =>
        {
            var (c, r) = FloorPlanGeometry.Footprint(p.ItemClass, p.ModelId is { } id ? models.GetValueOrDefault(id) : null, plan.TileSizeM, p.RotationDeg, p.Size);
            return (p, new TileRect(p.GridCol, p.GridRow, c, r));
        }).ToList();
    }
}
