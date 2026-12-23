using Dcim.Api.Common;
using Dcim.Api.Common.Errors;
using Dcim.Api.Common.Files;
using Dcim.Api.Database;
using Dcim.Api.Database.Entities;
using Dcim.Api.Modules.Assets;
using FluentValidation;
using Microsoft.EntityFrameworkCore;

namespace Dcim.Api.Modules.FloorPlans;

/// <summary>Room floor plans: size and grid, background drawing, and placing racks/equipment on tiles (plan steps 3.1–3.3).</summary>
public sealed class FloorPlanService(
    DcimDbContext db, FloorPlanRules rules, ItemService items, IFileStorage files,
    IValidator<FloorPlanWriteDto> planValidator, IValidator<PlacementWriteDto> placementValidator)
{
    public const long MaxBackgroundBytes = 50 * 1024 * 1024;

    // ============================================================ plan
    public async Task<FloorPlanDto> GetAsync(long roomId, CancellationToken ct)
    {
        var plan = await rules.PlanAsync(roomId, ct);
        var room = await db.Locations.AsNoTracking().FirstAsync(l => l.Id == roomId, ct);
        var index = await LocationIndex.LoadAsync(db, ct);
        var cols = FloorPlanGeometry.GridCount(plan.LengthM, plan.TileSizeM);
        var rows = FloorPlanGeometry.GridCount(plan.WidthM, plan.TileSizeM);
        var (cl, rl) = FloorPlanGeometry.Labels(cols, rows, plan.OriginCorner);
        var placed = await db.Items.CountAsync(i => i.LocationId == roomId && i.CabinetId == null && i.GridCol != null, ct);
        return new FloorPlanDto(roomId, room.Name, index.Path(roomId), room.SpaceType, plan.LengthM, plan.WidthM, plan.TileSizeM,
            plan.OriginCorner, cols, rows, cl, rl, Background(plan), placed, plan.UpdatedAt ?? plan.CreatedAt);
    }

    /// <summary>Create or change a room's floor plan. Refused if a placed object would end up outside the room or on top of another.</summary>
    public async Task<FloorPlanDto> PutAsync(long roomId, FloorPlanWriteDto dto, CancellationToken ct)
    {
        await planValidator.EnsureValidAsync(dto, ct);
        var room = await db.Locations.FirstOrDefaultAsync(l => l.Id == roomId, ct) ?? throw ApiException.NotFound("Room", roomId);
        if (room.Level != "room") throw ApiException.Invalid("roomId", $"{room.Name} is a {room.Level}. Floor plans belong to rooms.");

        var plan = await db.FloorPlans.FirstOrDefaultAsync(p => p.RoomId == roomId, ct);
        if (plan is null) db.FloorPlans.Add(plan = new FloorPlan { RoomId = roomId });
        else await rules.CheckResizeAsync(roomId, dto.LengthM, dto.WidthM, dto.TileSizeM, dto.OriginCorner, ct);

        // a smaller room or bigger tiles: vents past the new edge go
        plan.VentTiles = FloorPlanGeometry.InsideOnly(plan.VentTiles, FloorPlanGeometry.GridCount(dto.LengthM, dto.TileSizeM), FloorPlanGeometry.GridCount(dto.WidthM, dto.TileSizeM));
        plan.LengthM = dto.LengthM; plan.WidthM = dto.WidthM; plan.TileSizeM = dto.TileSizeM; plan.OriginCorner = dto.OriginCorner;
        plan.CalibX1 = dto.CalibX1; plan.CalibY1 = dto.CalibY1; plan.CalibX2 = dto.CalibX2; plan.CalibY2 = dto.CalibY2; plan.CalibDistanceM = dto.CalibDistanceM;
        plan.BackgroundOpacity = dto.BackgroundOpacity; plan.ShowBackground = dto.ShowBackground;
        room.LengthM = dto.LengthM; room.WidthM = dto.WidthM; room.AreaM2 = Math.Round(dto.LengthM * dto.WidthM, 2);
        await db.SaveChangesAsync(ct);
        return await GetAsync(roomId, ct);
    }

    // ============================================================ floor vents
    public async Task<List<TileDto>> PatchVentsAsync(long roomId, VentsPatchDto dto, CancellationToken ct)
    {
        var plan = await rules.PlanAsync(roomId, ct);   // 404 if the room or its plan is missing
        var cols = FloorPlanGeometry.GridCount(plan.LengthM, plan.TileSizeM);
        var rows = FloorPlanGeometry.GridCount(plan.WidthM, plan.TileSizeM);
        if (dto.Add.Any(t => t.Col < 0 || t.Row < 0 || t.Col >= cols || t.Row >= rows))
            throw ApiException.Invalid("add", $"A floor vent must lie inside the room ({cols} × {rows} tiles).");

        // the row is locked, so two people adding vents at once do not undo each other
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        plan = await db.FloorPlans.FromSql($"SELECT * FROM floor_plans WHERE room_id = {roomId} FOR UPDATE").FirstAsync(ct);
        var before = FloorPlanGeometry.Tiles(plan.VentTiles);
        var after = before.Except(dto.Remove).Union(dto.Add).OrderBy(t => t.Row).ThenBy(t => t.Col).ToList();
        if (!after.SequenceEqual(before))
        {
            plan.VentTiles = after.SelectMany(t => new[] { t.Col, t.Row }).ToArray();
            await db.SaveChangesAsync(ct);
        }
        await tx.CommitAsync(ct);
        return after;
    }

    // ============================================================ background
    /// <summary>
    /// Upload the room drawing. PNG/JPG are shown as they are; a PDF needs the browser-rendered PNG of its first page
    /// in <paramref name="png"/>; DXF is converted to SVG on the server; DWG is stored but cannot be shown.
    /// </summary>
    public async Task<FloorPlanDto> UploadBackgroundAsync(long roomId, IFormFile file, IFormFile? png, CancellationToken ct)
    {
        await rules.PlanAsync(roomId, ct);   // 404 if the room or its plan is missing
        var plan = await db.FloorPlans.FirstAsync(p => p.RoomId == roomId, ct);
        if (file.Length == 0) throw ApiException.Invalid("file", "The file is empty.");
        if (file.Length > MaxBackgroundBytes) throw ApiException.Invalid("file", "Floor plan drawings can be at most 50 MB.");

        var head = new byte[16];
        await using (var s = file.OpenReadStream()) _ = await s.ReadAtLeastAsync(head, head.Length, false, ct);
        var ext = Path.GetExtension(file.FileName).ToLowerInvariant();
        var type = DetectType(head, ext) ?? throw ApiException.Invalid("file", "Upload a PNG, JPG, PDF, DXF or DWG file.");

        var saved = new List<string>();
        try
        {
            string path;
            await using (var s = file.OpenReadStream()) path = await files.SaveAsync("floorplans", "background." + type, s, ct);
            saved.Add(path);
            string? display = null;
            switch (type)
            {
                case "png" or "jpg":
                    display = path;
                    break;
                case "pdf":
                    if (png is null) throw ApiException.Invalid("png", "For a PDF also send the PNG of its first page (the browser renders it).");
                    var pngHead = new byte[8];
                    await using (var s = png.OpenReadStream()) _ = await s.ReadAtLeastAsync(pngHead, 8, false, ct);
                    if (DetectType(pngHead, ".png") != "png") throw ApiException.Invalid("png", "The rendered page must be a PNG.");
                    await using (var s = png.OpenReadStream()) display = await files.SaveAsync("floorplans", "background.png", s, ct);
                    saved.Add(display);
                    break;
                case "dxf":
                    string svg;
                    await using (var s = file.OpenReadStream()) svg = DxfToSvg.Convert(s);
                    using (var ms = new MemoryStream(System.Text.Encoding.UTF8.GetBytes(svg))) display = await files.SaveAsync("floorplans", "background.svg", ms, ct);
                    saved.Add(display);
                    break;
            }

            var old = new[] { plan.BackgroundPath, plan.BackgroundPngPath }.Where(p => p is not null && !saved.Contains(p)).ToList();
            plan.BackgroundPath = path;
            plan.BackgroundType = type;
            plan.BackgroundPngPath = display;
            await db.SaveChangesAsync(ct);
            foreach (var p in old) files.Delete(p!);
        }
        catch
        {
            foreach (var p in saved) files.Delete(p);
            throw;
        }
        return await GetAsync(roomId, ct);
    }

    public async Task<(Stream Stream, string ContentType, string FileName)> OpenBackgroundAsync(long roomId, bool original, CancellationToken ct)
    {
        var plan = await rules.PlanAsync(roomId, ct);
        if (plan.BackgroundPath is null) throw new ApiException(404, "No background", "This room has no background drawing.");
        if (original)
            return (files.OpenRead(plan.BackgroundPath), ContentType(plan.BackgroundType!), "floorplan-original." + plan.BackgroundType);
        if (plan.BackgroundPngPath is null)
            throw ApiException.Conflict("DWG drawings cannot be shown in the browser. Save the drawing as DXF or PDF and upload that instead.");
        var ext = Path.GetExtension(plan.BackgroundPngPath).TrimStart('.');
        return (files.OpenRead(plan.BackgroundPngPath), ContentType(ext), "floorplan." + ext);
    }

    public async Task DeleteBackgroundAsync(long roomId, CancellationToken ct)
    {
        await rules.PlanAsync(roomId, ct);
        var plan = await db.FloorPlans.FirstAsync(p => p.RoomId == roomId, ct);
        var old = new[] { plan.BackgroundPath, plan.BackgroundPngPath }.Where(p => p is not null).Distinct().ToList();
        plan.BackgroundPath = null; plan.BackgroundType = null; plan.BackgroundPngPath = null;
        await db.SaveChangesAsync(ct);
        foreach (var p in old) files.Delete(p!);
    }

    // ============================================================ placements
    /// <summary>Racks and floor equipment in this room that are not on the plan yet (and not in storage/archived).</summary>
    public async Task<List<UnplacedItemDto>> UnplacedAsync(long roomId, CancellationToken ct)
    {
        var plan = await rules.PlanAsync(roomId, ct);
        var classes = FloorPlanGeometry.PlaceableClasses;
        var rows = await (from i in db.Items.AsNoTracking()
                          join m0 in db.Models on i.ModelId equals m0.Id into mj
                          from m in mj.DefaultIfEmpty()
                          join k0 in db.Makes on m.MakeId equals k0.Id into kj
                          from k in kj.DefaultIfEmpty()
                          join c0 in db.CabinetDetails on i.Id equals c0.ItemId into cj
                          from c in cj.DefaultIfEmpty()
                          join r0 in db.Rows on c.RowId equals r0.Id into rj
                          from r in rj.DefaultIfEmpty()
                          where i.LocationId == roomId && i.CabinetId == null && i.GridCol == null && classes.Contains(i.ItemClass)
                                && i.Status != ItemStatuses.Storage && i.Status != ItemStatuses.Archived
                          orderby i.ItemClass, i.Name
                          select new { Item = i, Model = m, Make = k.Name, Row = r.Name }).ToListAsync(ct);
        return rows.Select(x =>
        {
            var (fc, fr) = FloorPlanGeometry.Footprint(x.Item.ItemClass, x.Model, plan.TileSizeM, 0, SizeDto.Of(x.Item));
            var (w, d) = FloorPlanGeometry.SizeMm(x.Item.ItemClass, x.Model, SizeDto.Of(x.Item));
            return new UnplacedItemDto(x.Item.Id, x.Item.Name, x.Item.ItemClass, x.Item.Status, x.Make, x.Model?.Name, x.Item.ModelId, x.Row,
                x.Item.Customer, new FootprintDto(fc, fr, w, d));
        }).ToList();
    }

    /// <summary>Place an unplaced asset, or create a new one and place it (Edit layout › Place).</summary>
    public async Task<PlacementDto> PlaceAsync(long roomId, PlacementWriteDto dto, CancellationToken ct)
    {
        await placementValidator.EnsureValidAsync(dto, ct);
        var plan = await rules.PlanAsync(roomId, ct);
        await using var tx = await db.Database.BeginTransactionAsync(ct);

        long itemId;
        var created = false;
        if (dto.NewItem is { } n)
        {
            var model = await db.Models.AsNoTracking().FirstOrDefaultAsync(m => m.Id == n.ModelId, ct)
                        ?? throw ApiException.Invalid("newItem.modelId", $"Model {n.ModelId} does not exist.");
            // check the tiles before creating anything, so a refused placement leaves nothing behind
            await rules.CheckAsync(plan, null, n.Name.Trim(), model.ItemClass, model, n.Size, dto.GridCol, dto.GridRow, dto.RotationDeg, ct);
            long? rowId = null;
            if (!string.IsNullOrWhiteSpace(n.RowName) && model.ItemClass == ItemClasses.Cabinet)
            {
                var rowName = n.RowName.Trim();
                var row = await db.Rows.FirstOrDefaultAsync(r => r.RoomId == roomId && r.Name.ToLower() == rowName.ToLower(), ct);
                if (row is null) { db.Rows.Add(row = new Row { RoomId = roomId, Name = rowName }); await db.SaveChangesAsync(ct); }
                rowId = row.Id;
            }
            itemId = await items.CreateIdAsync(new ItemWriteDto
            {
                Name = n.Name, ItemClass = model.ItemClass, ModelId = model.Id, LocationId = roomId, Status = n.Status, Customer = n.Customer, Size = n.Size,
                Cabinet = model.ItemClass == ItemClasses.Cabinet ? new CabinetWriteDto(rowId, null, n.PowerLimitKw) : null,
            }, ct);
            created = true;
        }
        else itemId = dto.ItemId!.Value;

        var result = await SetAsync(plan, itemId, dto.GridCol, dto.GridRow, dto.RotationDeg, mustBeUnplaced: !created, ct);
        await tx.CommitAsync(ct);
        return result with { Created = created };
    }

    /// <summary>Move and/or rotate an object already on this room's plan.</summary>
    public async Task<PlacementDto> MoveAsync(long roomId, long itemId, PlacementPatchDto dto, CancellationToken ct)
    {
        var plan = await rules.PlanAsync(roomId, ct);
        var item = await db.Items.AsNoTracking().FirstOrDefaultAsync(i => i.Id == itemId && i.LocationId == roomId, ct)
                   ?? throw ApiException.NotFound("Item in this room", itemId);
        if (item.GridCol is null) throw ApiException.Conflict($"{item.Name} is not on the floor plan. Place it first.");
        return await SetAsync(plan, itemId, dto.GridCol ?? item.GridCol.Value, dto.GridRow ?? item.GridRow!.Value, dto.RotationDeg ?? item.RotationDeg, false, ct);
    }

    /// <summary>Give an object on the plan its own size (empty parts follow the model). Refused if it would no longer fit where it stands.</summary>
    public async Task<PlacementDto> ResizeAsync(long roomId, long itemId, SizeDto dto, CancellationToken ct)
    {
        var errors = new Dictionary<string, string[]>();
        SizeRules.Check(dto, "size", (field, message) => errors[field] = [message]);
        if (errors.Count > 0) throw ApiException.Invalid(errors);
        var plan = await rules.PlanAsync(roomId, ct);
        var item = await db.Items.FirstOrDefaultAsync(i => i.Id == itemId && i.LocationId == roomId, ct)
                   ?? throw ApiException.NotFound("Item in this room", itemId);
        if (item.GridCol is null) throw ApiException.Conflict($"{item.Name} is not on the floor plan. Place it first.");
        if (!FloorPlanGeometry.TakesTiles(item.ItemClass)) throw ApiException.Invalid("size", "A sensor has no size.");
        item.WidthMm = dto.WidthMm; item.DepthMm = dto.DepthMm; item.HeightMm = dto.HeightMm;
        return await SetAsync(plan, itemId, item.GridCol.Value, item.GridRow!.Value, item.RotationDeg, false, ct);
    }

    /// <summary>Take an object off the plan; the asset stays and goes back to the unplaced list.</summary>
    public async Task RemoveAsync(long roomId, long itemId, CancellationToken ct)
    {
        var item = await db.Items.FirstOrDefaultAsync(i => i.Id == itemId && i.LocationId == roomId, ct)
                   ?? throw ApiException.NotFound("Item in this room", itemId);
        if (item.GridCol is null) return;
        item.GridCol = null; item.GridRow = null;
        await db.SaveChangesAsync(ct);
    }

    /// <summary>PUT /items/{id}/placement: place/move in the item's own room, or remove when column/row are null.</summary>
    public async Task<PlacementDto?> SetItemPlacementAsync(long itemId, ItemPlacementDto dto, CancellationToken ct)
    {
        var item = await db.Items.AsNoTracking().FirstOrDefaultAsync(i => i.Id == itemId, ct) ?? throw ApiException.NotFound("Item", itemId);
        if (dto.GridCol is null || dto.GridRow is null)
        {
            if (dto.GridCol is not null || dto.GridRow is not null) throw ApiException.Invalid("gridRow", "Give both column and row, or neither to remove it from the plan.");
            await RemoveAsync(item.LocationId, itemId, ct);
            return null;
        }
        var plan = await rules.PlanAsync(item.LocationId, ct);
        return await SetAsync(plan, itemId, dto.GridCol.Value, dto.GridRow.Value, dto.RotationDeg, false, ct);
    }

    private async Task<PlacementDto> SetAsync(FloorPlan plan, long itemId, double col, double row, int rotation, bool mustBeUnplaced, CancellationToken ct)
    {
        var item = await db.Items.FirstOrDefaultAsync(i => i.Id == itemId, ct) ?? throw ApiException.NotFound("Item", itemId);
        if (item.LocationId != plan.RoomId)
        {
            var index = await LocationIndex.LoadAsync(db, ct);
            throw ApiException.Conflict($"{item.Name} is in {index.Path(item.LocationId)}. Change its location to this room first.");
        }
        if (item.CabinetId is not null)
        {
            var cab = await db.Items.Where(c => c.Id == item.CabinetId).Select(c => c.Name).FirstAsync(ct);
            throw ApiException.Conflict($"{item.Name} is mounted in {cab}. Only free-standing objects go on the floor plan.");
        }
        if (ItemRules.IsOffFloor(item.Status)) throw ApiException.Conflict($"{item.Name} is in {item.Status}. Change its status first.");
        if (mustBeUnplaced && item.GridCol is not null) throw ApiException.Conflict($"{item.Name} is already on the floor plan. Move it instead.");

        var model = item.ModelId is null ? null : await db.Models.AsNoTracking().FirstOrDefaultAsync(m => m.Id == item.ModelId, ct);
        (col, row) = (FloorPlanGeometry.Round(col), FloorPlanGeometry.Round(row));
        var rect = await rules.CheckAsync(plan, itemId, item.Name, item.ItemClass, model, SizeDto.Of(item), col, row, rotation, ct);
        (col, row) = (Math.Max(0, col), Math.Max(0, row));   // a touch past the wall is within the tolerance
        item.GridCol = col; item.GridRow = row; item.RotationDeg = rotation;
        await db.SaveChangesAsync(ct);

        var cols = FloorPlanGeometry.GridCount(plan.LengthM, plan.TileSizeM);
        var rows = FloorPlanGeometry.GridCount(plan.WidthM, plan.TileSizeM);
        return new PlacementDto(item.Id, item.Name, item.ItemClass, plan.RoomId, col, row, rotation, rect.Cols, rect.Rows,
            FloorPlanGeometry.RangeLabel(rect, cols, rows, plan.OriginCorner), false);
    }

    // ============================================================ helpers
    public static BackgroundDto? Background(FloorPlan plan)
    {
        if (plan.BackgroundType is null) return null;
        var display = plan.BackgroundPngPath is null ? null : Path.GetExtension(plan.BackgroundPngPath).TrimStart('.');
        var calib = plan.CalibDistanceM is { } d && plan.CalibX1 is { } x1 && plan.CalibY1 is { } y1 && plan.CalibX2 is { } x2 && plan.CalibY2 is { } y2
            ? new CalibrationDto(x1, y1, x2, y2, d) : null;
        return new BackgroundDto(plan.BackgroundType, display, display is not null,
            display is null ? "DWG cannot be shown in the browser. Save it as DXF or PDF and upload that." : null,
            plan.BackgroundOpacity, plan.ShowBackground, calib);
    }

    private static string? DetectType(byte[] h, string ext)
    {
        if (h.Length >= 8 && h[0] == 0x89 && h[1] == 0x50 && h[2] == 0x4E && h[3] == 0x47) return "png";
        if (h.Length >= 3 && h[0] == 0xFF && h[1] == 0xD8 && h[2] == 0xFF) return "jpg";
        if (h.Length >= 5 && h[0] == '%' && h[1] == 'P' && h[2] == 'D' && h[3] == 'F' && h[4] == '-') return "pdf";
        if (h.Length >= 4 && h[0] == 'A' && h[1] == 'C' && h[2] == '1' && char.IsDigit((char)h[3])) return "dwg";
        if (ext == ".dxf") return "dxf";   // text format without a fixed signature; the converter rejects anything that is not DXF
        return null;
    }

    private static string ContentType(string type) => type switch
    {
        "png" => "image/png",
        "jpg" => "image/jpeg",
        "svg" => "image/svg+xml",
        "pdf" => "application/pdf",
        "dxf" => "image/vnd.dxf",
        "dwg" => "image/vnd.dwg",
        _ => "application/octet-stream",
    };
}
