using Dcim.Api.Common.Errors;
using Dcim.Api.Database;
using Dcim.Api.Database.Entities;
using Microsoft.EntityFrameworkCore;

namespace Dcim.Api.Modules.Racks;

/// <summary>
/// Where an item may go inside a cabinet (plan step 2.4):
/// it must fit (u + height − 1 ≤ total U); no overlap on the same face ("both" rails block both faces);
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
                var faces = Faces(face, rails);

                if (model.Mounting == "rackable")
                {
                    var others = await (from i in db.Items.AsNoTracking()
                                        join m in db.Models on i.ModelId equals m.Id
                                        where i.CabinetId == cabinetId && i.Id != (itemId ?? 0) && i.UPosition != null && m.Mounting == "rackable"
                                        select new { i.Name, i.UPosition, i.Face, i.Rails, m.RuHeight }).ToListAsync(ct);
                    foreach (var o in others)
                    {
                        var oTop = o.UPosition!.Value + Math.Max(1, o.RuHeight ?? 1) - 1;
                        if (o.UPosition <= top && oTop >= u && Faces(o.Face, o.Rails).Overlaps(faces))
                            throw ApiException.Conflict($"U{u}–U{top} overlaps {o.Name} (U{o.UPosition}–U{oTop}).");
                    }
                }

                var now = DateTime.UtcNow;
                var reserved = await db.Reservations.AsNoTracking()
                    .Where(r => r.CabinetId == cabinetId && r.UFrom <= top && r.UTo >= u && (r.ExpiresAt == null || r.ExpiresAt > now))
                    .ToListAsync(ct);
                var hit = reserved.FirstOrDefault(r => Faces(r.Face, null).Overlaps(faces));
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

    /// <summary>Faces an item blocks: "both" rails block front and back.</summary>
    public static HashSet<string> Faces(string? face, string? rails) =>
        rails == "both" ? ["front", "back"] : [face ?? "front"];
}
