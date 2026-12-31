using System.Text.Json.Serialization;

namespace Dcim.Api.Modules.FloorPlans;

public record FloorPlanWriteDto
{
    public double LengthM { get; init; }
    public double WidthM { get; init; }
    public double TileSizeM { get; init; } = 0.6;
    public string OriginCorner { get; init; } = "top_left";
    public double? CalibX1 { get; init; }
    public double? CalibY1 { get; init; }
    public double? CalibX2 { get; init; }
    public double? CalibY2 { get; init; }
    public double? CalibDistanceM { get; init; }
    public double BackgroundOpacity { get; init; } = 0.5;
    public bool ShowBackground { get; init; } = true;
}

public record CalibrationDto(double X1, double Y1, double X2, double Y2, double DistanceM);

/// <summary>Background file: <c>displayType</c> is what the browser gets from GET …/background (png, jpg or svg); null when it cannot be shown (DWG).</summary>
public record BackgroundDto(string Type, string? DisplayType, bool Displayable, string? Note, double Opacity, bool Show, CalibrationDto? Calibration);

public record FloorPlanDto(
    long RoomId, string RoomName, string RoomPath, string SpaceType, double LengthM, double WidthM, double TileSizeM, string OriginCorner,
    int Cols, int Rows, List<string> ColumnLabels, List<string> RowLabels, BackgroundDto? Background, int PlacedCount, DateTime? UpdatedAt);

public record FootprintDto(double Cols, double Rows, double WidthMm, double DepthMm);

public record UnplacedItemDto(long Id, string Name, string ItemClass, string Status, string? MakeName, string? ModelName, long? ModelId,
    string? RowName, string? Customer, FootprintDto Footprint);

/// <summary>New asset created while placing (Edit layout › Create new asset).</summary>
public record NewPlacedItemDto
{
    public string Name { get; init; } = "";
    public long ModelId { get; init; }
    public string? RowName { get; init; }
    public string Status { get; init; } = "planned";
    public string? Customer { get; init; }
    public double? PowerLimitKw { get; init; }
    /// <summary>Own size; empty parts follow the model.</summary>
    public SizeDto? Size { get; init; }
}

public record PlacementWriteDto
{
    public long? ItemId { get; init; }
    public NewPlacedItemDto? NewItem { get; init; }
    /// <summary>Top-left corner in tiles; parts of a tile are allowed.</summary>
    public double GridCol { get; init; }
    public double GridRow { get; init; }
    public int RotationDeg { get; init; }
}

public record PlacementPatchDto(double? GridCol, double? GridRow, int? RotationDeg);

/// <summary>For PUT /items/{id}/placement: null column/row removes the item from the plan.</summary>
public record ItemPlacementDto(double? GridCol, double? GridRow, int RotationDeg = 0);

public record PlacementDto(long ItemId, string Name, string ItemClass, long RoomId, double GridCol, double GridRow, int RotationDeg,
    double FootprintCols, double FootprintRows, string Tiles, bool Created);

/// <summary>One tile of the grid, counted from 0 at the top-left corner.</summary>
public record TileDto(int Col, int Row);

/// <summary>Tiles that become floor vents and tiles that stop being one. Tiles already in that state are left alone.</summary>
public record VentsPatchDto
{
    public List<TileDto> Add { get; init; } = [];
    public List<TileDto> Remove { get; init; } = [];
}

// ------------------------------------------------------------------ scene
public record SceneGridDto(int Cols, int Rows, double TileSizeM, double LengthM, double WidthM, string OriginCorner,
    List<string> ColumnLabels, List<string> RowLabels);

public record LiveValueDto(long PointId, string Role, string Name, double? Value, string? Text, string? Unit, DateTime? Ts, string Quality);

public record AlarmStateDto(string State, int Count);   // none | warning | critical

public record SceneRackDto(int TotalU, int UsedU, double UsedPct, double BudgetedKw, double? MeasuredKw, double? PowerLimitKw,
    double? BudgetPct, double? MaxInletTempC, string? RowName, int ItemCount, int SensorCount)
{
    /// <summary>Measured kW as % of the power limit.</summary>
    public double? MeasuredPct { get; init; }
    /// <summary>Weight of the rack's contents, the most it may carry, and the first as % of the second (null = no limit set).</summary>
    public double WeightKg { get; init; }
    public double? MaxWeightKg { get; init; }
    public double? WeightPct { get; init; }
}

/// <summary>Room average / maximum of every sensor in the room.</summary>
public record SceneEnvironmentDto(double? AvgTempC, double? MaxTempC, double? AvgHumidityPct, double? MaxHumidityPct, int SensorCount);

public record SceneSensorDto(long? CabinetId, string? CabinetName, string? SensorPosition, double X, double Y, double HeightM,
    double? TemperatureC, double? HumidityPct, DateTime? Ts);

/// <summary>What a UPS, generator or floor PDU can deliver, or a cooling unit can take away (kW), and the group that covers for it.</summary>
public record SceneRatingDto(double? Kva, double? Kw, string? RedundancyGroup, double? FuelTankL, double? FuelUseLPerKwh);

public record SceneObjectDto
{
    public long Id { get; init; }
    public string Name { get; init; } = "";
    public string ItemClass { get; init; } = "";
    public string Status { get; init; } = "";
    public string? MakeName { get; init; }
    public string? ModelName { get; init; }
    public string? Customer { get; init; }
    /// <summary>Top-left corner of the footprint in tiles; null for sensors mounted in racks.</summary>
    public double? GridCol { get; init; }
    public double? GridRow { get; init; }
    public int RotationDeg { get; init; }
    public double FootprintCols { get; init; }
    public double FootprintRows { get; init; }
    public double WidthMm { get; init; }
    public double DepthMm { get; init; }
    public double HeightMm { get; init; }
    /// <summary>Own size of the asset (empty parts follow the model), and the size it has without one.</summary>
    public SizeDto Size { get; init; } = new();
    public SizeDto ModelSize { get; init; } = new();
    public string? Tiles { get; init; }
    public string CommStatus { get; init; } = "none";   // none | unknown | online | offline
    public AlarmStateDto Alarm { get; init; } = new("none", 0);
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public SceneRackDto? Rack { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public SceneSensorDto? Sensor { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public List<LiveValueDto>? Values { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public SceneRatingDto? Rating { get; init; }
}

/// <summary>A door in a wall or a gate in a fence: <c>side</c> top, bottom, left or right; <c>atM</c> is its middle, along that side from the left or top; <c>opens</c> in or out.</summary>
public record AreaDoorDto(string Side, double AtM, double WidthM, string Opens = "in");

/// <summary>Something that stands in an area and is no asset, such as a desk or a shelf: drawing only. <c>acrossM</c> and <c>downM</c> are its middle, from the left and top of the area.</summary>
public record AreaFittingDto(string Kind, double AcrossM, double DownM, int RotationDeg = 0);

/// <summary>A part of the room with its own walls, in metres from the top-left corner of the plan.</summary>
public record SceneAreaDto(long Id, string Name, double LeftM, double TopM, double LengthM, double WidthM, string Boundary, int RotationDeg, List<AreaDoorDto> Doors, List<AreaFittingDto> Fittings);

/// <summary>For POST and PUT of an area: all of it, with every door it has.</summary>
public record AreaWriteDto
{
    public string Name { get; init; } = "";
    public double LeftM { get; init; }
    public double TopM { get; init; }
    public double LengthM { get; init; }
    public double WidthM { get; init; }
    public string Boundary { get; init; } = "wall";   // wall | fence | none
    /// <summary>How far the area was turned since it was drawn; the sizes and doors are as they stand now.</summary>
    public int RotationDeg { get; init; }
    public List<AreaDoorDto> Doors { get; init; } = [];
    /// <summary>Left out: the area keeps what stands in it.</summary>
    public List<AreaFittingDto>? Fittings { get; init; }
}

/// <summary>What is mounted in one rack, as the room view draws it on the rack's front.</summary>
public record RackFrontDto(long CabinetId, List<RackFrontItemDto> Items);

public record RackFrontItemDto(long Id, string Name, string ItemClass, int RuHeight, int UPosition, string? Face, string Status);

/// <summary>A rack on the plan that holds what was searched for: how many items, and which makes and models.</summary>
public record RackFoundDto(long CabinetId, int Count, List<FoundModelDto> Models);

public record FoundModelDto(string Name, int Count);

public record SceneDto(long RoomId, string RoomName, string SpaceType, SceneGridDto Grid, BackgroundDto? Background,
    List<SceneObjectDto> Objects, int UnplacedCount, DateTime GeneratedAt)
{
    public SceneEnvironmentDto? Environment { get; init; }
    public List<SceneAreaDto> Areas { get; init; } = [];
    /// <summary>Floor vents: tiles that let cold air out of the raised floor.</summary>
    public List<TileDto> Vents { get; init; } = [];
}
