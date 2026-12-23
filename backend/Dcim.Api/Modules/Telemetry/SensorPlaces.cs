using Dcim.Api.Database;

namespace Dcim.Api.Modules.Telemetry;

/// <summary>Where a sensor measures: the air of the room, the air a rack blows out, or the open air of a fenced yard.</summary>
public enum SensorPlace { Room, RackRear, Outdoors }

public static class SensorPlaces
{
    /// <summary>Sensors at the back of a rack.</summary>
    public static IQueryable<long> RearIds(DcimDbContext db) =>
        db.Items.Where(i => i.CabinetId != null && i.SensorPosition != null && i.SensorPosition.StartsWith("rear")).Select(i => i.Id);

    /// <summary>Sensors that stand inside a fenced area (a generator yard).</summary>
    public static IQueryable<long> OutdoorIds(DcimDbContext db) =>
        from i in db.Items
        join p in db.FloorPlans on i.LocationId equals p.RoomId
        join a in db.FloorAreas on p.Id equals a.FloorPlanId
        where a.Boundary == "fence" && i.CabinetId == null && i.GridCol != null && i.GridRow != null
            && (i.GridCol + 0.5) * p.TileSizeM >= a.LeftM && (i.GridCol + 0.5) * p.TileSizeM < a.LeftM + a.LengthM
            && (i.GridRow + 0.5) * p.TileSizeM >= a.TopM && (i.GridRow + 0.5) * p.TileSizeM < a.TopM + a.WidthM
        select i.Id;
}
