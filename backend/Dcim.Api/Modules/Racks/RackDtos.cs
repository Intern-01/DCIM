namespace Dcim.Api.Modules.Racks;

public record ElevationItemDto(
    long Id, string Name, string ItemClass, string Status, string? MakeName, string? ModelName, string Mounting,
    int? UPosition, int RuHeight, string? Face, string? Rails, string? ZeroUSide, double? BudgetedW, double? WeightKg,
    long? ModelId = null, bool HasFrontImage = false, bool HasRearImage = false,
    double? DepthMm = null, bool FullDepth = false);

public record ReservationDto(long Id, int UFrom, int UTo, string Face, string? ReservedFor, string? RequestedBy, DateTime? ExpiresAt, bool Expired);

public record ReservationWriteDto(int UFrom, int UTo, string Face = "front", string? ReservedFor = null, string? RequestedBy = null, DateTime? ExpiresAt = null);

/// <summary>Rack summary (plan step 2.5). Measured values come from telemetry in phase 5; null until then.</summary>
public record RackSummaryDto(
    long CabinetId, string Name, int TotalU, int UsedU, int FreeU, int ReservedU, int LargestFreeBlockU, double UsedPct,
    int ItemCount, int DeviceCount,
    double BudgetedW, double? PowerLimitKw, double? BudgetPct, double? MeasuredKw,
    double WeightKg, double? MaxWeightKg,
    double? AmpsCapacity, double BudgetedAmps, double? MeasuredAmps,
    double? BtuCapacity, double BudgetedBtu, double? MeasuredBtu)
{
    /// <summary>Hottest front inlet sensor in the rack (°C), from live values.</summary>
    public double? MaxInletC { get; init; }
}

public record ElevationDto(
    long CabinetId, string Name, string LocationPath, string? RowName, int TotalU,
    List<ElevationItemDto> Items, List<ElevationItemDto> ZeroU, List<ElevationItemDto> Unpositioned,
    List<ReservationDto> Reservations, RackSummaryDto Summary)
{
    public required string Status { get; init; }
    /// <summary>Outside size for the 3D drawing: the cabinet's own, else its model's; null when neither has one.</summary>
    public double? WidthMm { get; init; }
    public double? DepthMm { get; init; }
}

/// <summary>The racks of one row, or those of a room that stand in no row (RowName null).</summary>
public record RackRowDto(string? RowName, string LocationPath, List<ElevationDto> Racks);
