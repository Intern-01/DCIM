using Dcim.Api.Common.Errors;
using Dcim.Api.Database;
using Dcim.Api.Database.Entities;
using Microsoft.EntityFrameworkCore;

namespace Dcim.Api.Modules.Racks;

/// <summary>
/// Where an item may go inside a cabinet (plan step 2.4):
/// it must fit (u + height − 1 ≤ total U); no overlap on the same face ("both" rails and full-depth models block both faces);
/// zero-U and shelf items are exempt from U overlap; a reserved U range blocks other items.
/// </summary>
public sealed class RackRules(DcimDbContext db)
{
    public const int DefaultTotalU = 42;

    public record Placement(long CabinetId, long LocationId, int? UPosition, string? Face, string? Rails, string? ZeroUSide);

    public async Task<Placement> CheckAsync(long? itemId, ItemModel model, long cabinetId, int? u, string? face, string? rails, string? zeroUSide, CancellationToken ct)
    {
        var cabinet = await db.Items.AsNoTracking().FirstOrDefaultAsync(i => i.Id == cabinetId, ct)
                      ?? throw ApiException.Invalid("cabinetId", $"Rack {cabinetId} does not exist.");
        if (cabinet.ItemClass != ItemClasses.Cabinet) throw ApiException.Invalid("cabinetId", $"{cabinet.Name} is not a rack.");
        if (cabinet.Id == itemId) throw ApiException.Invalid("cabinetId", "An item cannot be placed inside itself.");
        var totalU = await TotalUAsync(cabinetId, ct);

        switch (model.Mounting)
        {
            case "zero_u":
                if (u is not null) throw ApiException.Invalid("uPosition", "Zero-U items (e.g. vertical PDUs) have no U position.");
                return new Placement(cabinetId, cabinet.LocationId, null, null, null, zeroUSide ?? "left");

            case "rackable":
            case "shelf":
            {
                if (u is null) throw ApiException.Invalid("uPosition", "Choose the U position for this rack-mounted item.");
                var height = Math.Max(1, model.RuHeight ?? 1);
                var top = u.Value + height - 1;
                if (top > totalU)
                    throw ApiException.Conflict($"{model.Name} is {height}U: at U{u} it would reach U{top}, but the rack has {totalU}U.");
                face ??= "front";
                if (rails == "both") face = "front";
                var faces = Faces(face, rails, model.FullDepth);

                if (model.Mounting == "rackable")
                {
                    var others = await (from i in db.Items.AsNoTracking()
                                        join m in db.Models on i.ModelId equals m.Id
                                        where i.CabinetId == cabinetId && i.Id != (itemId ?? 0) && i.UPosition != null && m.Mounting == "rackable"
                                        select new { i.Name, i.UPosition, i.Face, i.Rails, m.RuHeight, m.FullDepth }).ToListAsync(ct);
                    foreach (var o in others)
                    {
                        var oTop = o.UPosition!.Value + Math.Max(1, o.RuHeight ?? 1) - 1;
                        if (o.UPosition <= top && oTop >= u && Faces(o.Face, o.Rails, o.FullDepth).Overlaps(faces))
                            throw ApiException.Conflict($"U{u}–U{top} overlaps {o.Name} (U{o.UPosition}–U{oTop}).");
                    }
                }

                var now = DateTime.UtcNow;
                var reserved = await db.Reservations.AsNoTracking()
                    .Where(r => r.CabinetId == cabinetId && r.UFrom <= top && r.UTo >= u && (r.ExpiresAt == null || r.ExpiresAt > now))
                    .ToListAsync(ct);
                var hit = reserved.FirstOrDefault(r => faces.Contains(r.Face));
                if (hit is not null)
                    throw ApiException.Conflict($"U{hit.UFrom}–U{hit.UTo} is reserved{(hit.ReservedFor is null ? "" : " for " + hit.ReservedFor)}.");

                return new Placement(cabinetId, cabinet.LocationId, u, face, rails, null);
            }

            case "none" when model.ItemClass == ItemClasses.Sensor:
                if (u is not null) throw ApiException.Invalid("uPosition", "Sensors have no U position; set the sensor position (front top/middle/bottom, rear …) instead.");
                return new Placement(cabinetId, cabinet.LocationId, null, null, null, null);

            default:
                throw ApiException.Invalid("cabinetId", $"{model.Name} is {model.Mounting.Replace('_', '-')} and cannot be placed in a rack.");
        }
    }

    /// <summary>What a model takes of a rack.</summary>
    public record ModelShape(string Mounting, int? RuHeight, bool FullDepth)
    {
        public int Units => Math.Max(1, RuHeight ?? 1);
        public bool InRack => Mounting is "rackable" or "shelf";
    }

    /// <summary>
    /// A model whose height, depth or mounting changes: every item of it that is in a rack must still fit where it is, with nothing
    /// (an item or a live reservation) in the space it takes over. What it touched before the change is not held against it.
    /// </summary>
    public async Task CheckModelAsync(ItemModel model, ModelShape was, CancellationToken ct)
    {
        var shape = new ModelShape(model.Mounting, model.RuHeight, model.FullDepth);
        if (shape == was) return;
        var now = DateTime.UtcNow;
        var racks = db.Items.Where(i => i.ModelId == model.Id && i.UPosition != null).Select(i => i.CabinetId);
        var mounted = (await (from i in db.Items.AsNoTracking()
                              join m in db.Models.AsNoTracking() on i.ModelId equals m.Id
                              join c in db.Items on i.CabinetId equals c.Id
                              where racks.Contains(i.CabinetId) && i.UPosition != null
                              orderby c.Name, i.UPosition
                              select new { i.Id, i.Name, i.ModelId, CabinetId = c.Id, Rack = c.Name, U = i.UPosition!.Value, i.Face, i.Rails, m.RuHeight, m.FullDepth, m.Mounting }).ToListAsync(ct))
            .Select(i => new Mounted(i.Id, i.Name, i.ModelId == model.Id, i.CabinetId, i.Rack, i.U, i.Face, i.Rails, new ModelShape(i.Mounting, i.RuHeight, i.FullDepth))).ToList();
        if (mounted.Count == 0) return;
        if (!shape.InRack)
            throw ApiException.Conflict($"{mounted.Count(i => i.OfModel)} item(s) of this model stand at a U position in a rack. Take them out before changing the mounting.");

        var totals = await db.CabinetDetails.AsNoTracking().Where(c => racks.Contains(c.ItemId)).ToDictionaryAsync(c => c.ItemId, c => c.TotalU, ct);
        var reserved = (await db.Reservations.AsNoTracking().Where(r => racks.Contains(r.CabinetId) && (r.ExpiresAt == null || r.ExpiresAt > now)).ToListAsync(ct))
            .ToLookup(r => r.CabinetId);
        var onlyDepth = shape with { FullDepth = was.FullDepth } == was;
        var refused = onlyDepth ? "This model cannot be full depth yet" : shape.Units != was.Units ? $"This model cannot be {shape.Units}U yet" : "This model cannot be changed yet";
        foreach (var rack in mounted.GroupBy(i => i.CabinetId))
            foreach (var i in rack.Where(i => i.OfModel))
            {
                var after = i with { Shape = shape };
                var total = totals.GetValueOrDefault(i.CabinetId, DefaultTotalU);
                if (after.Top > total && after.Top > i.Top) throw ApiException.Conflict($"{refused}: {i.Name} in rack {i.Rack} would reach U{after.Top}, but the rack has {total}U.");
                foreach (var o in rack.Where(o => o.Id != i.Id && !i.Hits(o)))
                    if (after.Hits(o.OfModel ? o with { Shape = shape } : o))
                        throw ApiException.Conflict(onlyDepth
                            ? $"{refused}: {o.Name} is mounted behind {i.Name} in rack {i.Rack}, U{i.U}."
                            : $"{refused}: {i.Name} in rack {i.Rack}, U{i.U}, would overlap {o.Name} at U{o.U}.");
                foreach (var r in reserved[rack.Key])
                    if (after.Covers(r.UFrom, r.UTo, r.Face) && !i.Covers(r.UFrom, r.UTo, r.Face))
                        throw ApiException.Conflict(onlyDepth
                            ? $"{refused}: U{r.UFrom}–U{r.UTo} is reserved behind {i.Name} in rack {i.Rack}."
                            : $"{refused}: {i.Name} in rack {i.Rack} would take U{r.UFrom}–U{r.UTo}, which is reserved.");
            }
    }

    private record Mounted(long Id, string Name, bool OfModel, long CabinetId, string Rack, int U, string? Face, string? Rails, ModelShape Shape)
    {
        public int Top => U + Shape.Units - 1;
        public bool Covers(int from, int to, string face) => U <= to && Top >= from && Faces(Face, Rails, Shape.FullDepth).Contains(face);
        /// <summary>Shelves stand on what is there, so only two rack-mounted items can be in each other's way.</summary>
        public bool Hits(Mounted o) => Shape.Mounting == "rackable" && o.Shape.Mounting == "rackable" && U <= o.Top && Top >= o.U
            && Faces(Face, Rails, Shape.FullDepth).Overlaps(Faces(o.Face, o.Rails, o.Shape.FullDepth));
    }

    public async Task<int> TotalUAsync(long cabinetId, CancellationToken ct) =>
        await db.CabinetDetails.AsNoTracking().Where(c => c.ItemId == cabinetId).Select(c => (int?)c.TotalU).FirstOrDefaultAsync(ct) ?? DefaultTotalU;

    /// <summary>Which U hold an item, front or back; index 1 is U1.</summary>
    public static bool[] UsedUnits(int totalU, IEnumerable<(int U, int Height)> items)
    {
        var used = new bool[totalU + 1];
        foreach (var (first, height) in items)
            for (var u = first; u < first + height && u <= totalU; u++) used[u] = true;
        return used;
    }

    /// <summary>Faces an item blocks: "both" rails or a full-depth model block front and back.</summary>
    public static HashSet<string> Faces(string? face, string? rails, bool fullDepth) =>
        fullDepth || rails == "both" ? ["front", "back"] : [face ?? "front"];
}
