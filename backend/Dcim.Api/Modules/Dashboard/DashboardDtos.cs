namespace Dcim.Api.Modules.Dashboard;

/// <summary>A live reading on a dashboard tile: number or text, unit, point (for its trend), quality.</summary>
public record LiveDto(long? PointId, double? Value, string? Text, string? Unit, DateTime? Ts, string Quality);

public record UpsTileDto(long ItemId, string Name, string Room, string CommStatus,
    LiveDto? Mode, LiveDto? LoadPct, LiveDto? BatteryPct, LiveDto? RuntimeMin, LiveDto? OutputKw, LiveDto? Alarm, double? RatingKw);

public record GeneratorTileDto(long ItemId, string Name, string Room, string CommStatus,
    LiveDto? Status, LiveDto? Mode, LiveDto? FuelPct, LiveDto? OutputKw, LiveDto? BatteryV, LiveDto? RunHours, LiveDto? Alarm, double? RatingKw);

public record CoolingTileDto(long ItemId, string Name, string Room, string CommStatus, LiveDto? Status, LiveDto? SupplyC, LiveDto? ReturnC, LiveDto? Alarm);

public record RoomEnvDto(long LocationId, string Name, string SpaceType, double? AvgTempC, double? MaxTempC, double? AvgHumidityPct, double? MaxHumidityPct, int SensorCount);

public record RackRowDto(long CabinetId, string Name, long RoomId, string Room, string? RowName,
    int TotalU, int UsedU, int ReservedU, int FreeU, int LargestFreeBlockU, double UsedPct,
    double BudgetKw, double? MeasuredKw, double? LimitKw, double? BudgetPct, double? MeasuredPct,
    double? MaxInletC, double WeightKg, double? MaxWeightKg, int ItemCount);

/// <summary>How many items share a key. <c>Id</c>: the location, make or model the key names, where there is one.</summary>
public record CountDto(string Key, int Count, long? Id = null);

public record DeviceCountsDto(int Total, int Online, int Offline, int Unknown, int Disabled);

public record AlarmCountsDto(int Active, int Critical, int Warning, int Unacknowledged, bool AnyEver);

public record OverviewDto(
    IReadOnlyList<UpsTileDto> Ups, IReadOnlyList<GeneratorTileDto> Generators, IReadOnlyList<CoolingTileDto> Cooling,
    int Racks, int Items, int TotalU, int UsedU, double UsedPct,
    double BudgetKw, double? MeasuredKw, double? CapacityKw,
    DeviceCountsDto Devices, AlarmCountsDto Alarms,
    IReadOnlyList<RoomEnvDto> Rooms, IReadOnlyList<RackRowDto> HottestRacks, DateTime GeneratedAt);

public record InventoryDto(int Items, IReadOnlyList<CountDto> ByClass, IReadOnlyList<CountDto> ByStatus, IReadOnlyList<CountDto> ByRoom,
    IReadOnlyList<CountDto> ByMake, IReadOnlyList<CountDto> ByModel, IReadOnlyList<ClassStatusDto> ClassStatus, IReadOnlyList<CountDto> DevicesByProtocol, DeviceCountsDto Devices);

public record ClassStatusDto(string ItemClass, int Planned, int Installed, int PoweredOff, int Storage, int Archived);

public record RoomSpaceDto(long LocationId, string Name, int Racks, int TotalU, int UsedU, int ReservedU, int FreeU, double UsedPct, double BudgetKw, double? LimitKw);

public record SpaceDto(int TotalU, int UsedU, int ReservedU, int FreeU, double UsedPct, IReadOnlyList<RoomSpaceDto> Rooms, IReadOnlyList<RackRowDto> Racks);

public record FloorPduTileDto(long ItemId, string Name, string Room, string CommStatus, LiveDto? Kw, LiveDto? CurrentA, LiveDto? VoltageV, LiveDto? Kwh, double? RatingKw);

public record PowerDashDto(
    IReadOnlyList<UpsTileDto> Ups, IReadOnlyList<GeneratorTileDto> Generators, IReadOnlyList<FloorPduTileDto> FloorPdus,
    double BudgetKw, double? MeasuredKw, double? LimitKw, IReadOnlyList<RackRowDto> Racks, int PowerWarnings);

/// <summary>Measured load of the racks over time: the sum of their rack PDUs.</summary>
public record PowerTrendDto(DateTime From, DateTime To, string Bucket, IReadOnlyList<PowerTrendValueDto> Values);

public record PowerTrendValueDto(DateTime Ts, double Kw);

public record TrendValueDto(DateTime Ts, double Avg, double Min, double Max);

public record RoomTrendDto(long LocationId, string Name, IReadOnlyList<TrendValueDto> Temperature, IReadOnlyList<TrendValueDto> Humidity);

/// <summary>TemperaturePoints, HumidityPoints: the points to open the trend report with, room sensors first.</summary>
public record EnvironmentDto(IReadOnlyList<RoomEnvDto> Rooms, IReadOnlyList<RackRowDto> Racks, IReadOnlyList<CoolingTileDto> Cooling,
    DateTime From, DateTime To, string Bucket, IReadOnlyList<RoomTrendDto> Trends,
    IReadOnlyList<long> TemperaturePoints, IReadOnlyList<long> HumidityPoints);

public record AlarmRowDto(long Id, string Severity, string Kind, string Message, string? ItemName, long? ItemId, DateTime RaisedAt, bool Acknowledged);

public record AlarmsDashDto(AlarmCountsDto Counts, IReadOnlyList<CountDto> ByRoom, IReadOnlyList<AlarmRowDto> Recent);
