namespace Dcim.Api.Modules.Locations;

public record LocationDto(
    long Id, string Code, string Name, string Level, long? ParentId, string Path, string SpaceType, bool CanContainAssets,
    string Timezone, string Status, string? Country, string? Street, string? City, string? State, string? PostalCode,
    double? Latitude, double? Longitude, double? AreaM2, double? LengthM, double? WidthM, double? RaisedFloorHeightM,
    double? PowerCapacityKw, double? CoolingCapacityKw, int ChildCount, int ItemCount);

public record LocationTreeNode(
    long Id, string Code, string Name, string Level, string SpaceType, bool CanContainAssets, string Status,
    int ItemCount, int RackCount, List<LocationTreeNode> Children);

public record LocationWriteDto(
    string Code, string Name, string Level, long? ParentId, string SpaceType = "other", bool CanContainAssets = false,
    string Timezone = "Asia/Singapore", string Status = "active", string? Country = null, string? Street = null,
    string? City = null, string? State = null, string? PostalCode = null, double? Latitude = null, double? Longitude = null,
    double? AreaM2 = null, double? LengthM = null, double? WidthM = null, double? RaisedFloorHeightM = null,
    double? PowerCapacityKw = null, double? CoolingCapacityKw = null);

public record RowDto(long Id, long RoomId, string Name, string AisleType, int CabinetCount);
public record RowWriteDto(string Name, string AisleType = "none");
