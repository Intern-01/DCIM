using System.ComponentModel.DataAnnotations.Schema;

namespace Dcim.Api.Database.Entities;

[Table("locations")]
public class Location : Entity
{
    public string Code { get; set; } = "";
    public string Name { get; set; } = "";
    public string Level { get; set; } = "site";            // site | building | floor | room
    public long? ParentId { get; set; }
    public string SpaceType { get; set; } = "other";       // white | grey | other
    public bool CanContainAssets { get; set; }
    public string Timezone { get; set; } = "Asia/Singapore";
    public string Status { get; set; } = "active";         // active | inactive
    public string? Country { get; set; }
    public string? Street { get; set; }
    public string? City { get; set; }
    public string? State { get; set; }
    public string? PostalCode { get; set; }
    public double? Latitude { get; set; }
    public double? Longitude { get; set; }
    public double? AreaM2 { get; set; }
    public double? LengthM { get; set; }
    public double? WidthM { get; set; }
    public double? RaisedFloorHeightM { get; set; }
    public double? PowerCapacityKw { get; set; }
    public double? CoolingCapacityKw { get; set; }
}

[Table("users")]
public class User : Entity
{
    public string Username { get; set; } = "";
    public string? FullName { get; set; }
    public string? Email { get; set; }
    public string? Mobile { get; set; }
    public string? PasswordHash { get; set; }
    public string Role { get; set; } = "viewer";           // admin | editor | viewer
    public bool IsActive { get; set; } = true;
    public DateTime? LastLoginAt { get; set; }
    public bool MustChangePassword { get; set; }
    public int FailedLogins { get; set; }
    public DateTime? LockedUntil { get; set; }
    public DateTime? PasswordChangedAt { get; set; }
}

[Table("user_location_scopes")]
public class UserLocationScope : Entity
{
    public long UserId { get; set; }
    public long LocationId { get; set; }
}

[Table("rows")]
public class Row : Entity
{
    public long RoomId { get; set; }
    public string Name { get; set; } = "";
}

/// <summary>A part of a room on its floor plan (a hall, a UPS room, a yard), in metres from the top-left corner.</summary>
[Table("floor_areas")]
public class FloorArea : Entity
{
    public long FloorPlanId { get; set; }
    public string Name { get; set; } = "";
    public double LeftM { get; set; }
    public double TopM { get; set; }
    public double LengthM { get; set; }
    public double WidthM { get; set; }
    public string Boundary { get; set; } = "wall";         // wall | fence | none
    /// <summary>0, 90, 180 or 270: how far it was turned since it was drawn. The sizes and doors are as they stand now.</summary>
    public int RotationDeg { get; set; }
    /// <summary>JSON array of its doors: side, atM (middle of the door along that side, from the left or top), widthM, opens (jsonb).</summary>
    public string Doors { get; set; } = "[]";
    /// <summary>JSON array of what stands in the area and is no asset: kind, acrossM and downM (its middle, from the left and top of the area), rotationDeg (jsonb).</summary>
    public string Fittings { get; set; } = "[]";
}

[Table("floor_plans")]
public class FloorPlan : Entity
{
    public long RoomId { get; set; }
    public double LengthM { get; set; }
    public double WidthM { get; set; }
    public double TileSizeM { get; set; } = 0.6;
    public string OriginCorner { get; set; } = "top_left";
    public string? BackgroundPath { get; set; }
    public string? BackgroundType { get; set; }            // png | jpg | pdf | dxf | dwg
    public string? BackgroundPngPath { get; set; }
    public double? CalibX1 { get; set; }
    public double? CalibY1 { get; set; }
    public double? CalibX2 { get; set; }
    public double? CalibY2 { get; set; }
    public double? CalibDistanceM { get; set; }
    public double BackgroundOpacity { get; set; } = 0.5;
    public bool ShowBackground { get; set; } = true;
    /// <summary>Tiles that are floor vents (cold air), as column, row pairs counted from the top-left corner.</summary>
    public int[] VentTiles { get; set; } = [];
}
