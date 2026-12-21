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

public record FootprintDto(int Cols, int Rows, double WidthMm, double DepthMm);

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
}

public record PlacementWriteDto
{
    public long? ItemId { get; init; }
    public NewPlacedItemDto? NewItem { get; init; }
    public int GridCol { get; init; }
    public int GridRow { get; init; }
    public int RotationDeg { get; init; }
}

public record PlacementPatchDto(int? GridCol, int? GridRow, int? RotationDeg);

/// <summary>For PUT /items/{id}/placement: null column/row removes the item from the plan.</summary>
public record ItemPlacementDto(int? GridCol, int? GridRow, int RotationDeg = 0);

public record PlacementDto(long ItemId, string Name, string ItemClass, long RoomId, int GridCol, int GridRow, int RotationDeg,
    int FootprintCols, int FootprintRows, string Tiles, bool Created);

// ------------------------------------------------------------------ scene
public record SceneGridDto(int Cols, int Rows, double TileSizeM, double LengthM, double WidthM, string OriginCorner,
    List<string> ColumnLabels, List<string> RowLabels);

public record LiveValueDto(long PointId, string Role, string Name, double? Value, string? Text, string? Unit, DateTime? Ts, string Quality);

public record AlarmStateDto(string State, int Count);   // none | warning | critical

public record SceneRackDto(int TotalU, int UsedU, double UsedPct, double BudgetedKw, double? MeasuredKw, double? PowerLimitKw,
    double? BudgetPct, double? MaxInletTempC, string? RowName, string? AisleType, int ItemCount, int SensorCount)
{
    /// <summary>Measured kW as % of the power limit.</summary>
    public double? MeasuredPct { get; init; }
}

/// <summary>Room average / maximum of every sensor in the room.</summary>
public record SceneEnvironmentDto(double? AvgTempC, double? MaxTempC, double? AvgHumidityPct, double? MaxHumidityPct, int SensorCount);

public record SceneSensorDto(long? CabinetId, string? CabinetName, string? SensorPosition, double X, double Y, double HeightM,
    double? TemperatureC, double? HumidityPct, DateTime? Ts);

public record SceneObjectDto
{
    public long Id { get; init; }
    public string Name { get; init; } = "";
    public string ItemClass { get; init; } = "";
    public string Status { get; init; } = "";
    public string? MakeName { get; init; }
    public string? ModelName { get; init; }
    public string? Customer { get; init; }
    /// <summary>Top-left tile of the footprint; null for sensors mounted in racks.</summary>
    public int? GridCol { get; init; }
    public int? GridRow { get; init; }
    public int RotationDeg { get; init; }
    public int FootprintCols { get; init; }
    public int FootprintRows { get; init; }
    public double WidthMm { get; init; }
    public double DepthMm { get; init; }
    public double HeightMm { get; init; }
    public string? Tiles { get; init; }
    public string CommStatus { get; init; } = "none";   // none | unknown | online | offline
    public AlarmStateDto Alarm { get; init; } = new("none", 0);
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public SceneRackDto? Rack { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public SceneSensorDto? Sensor { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public List<LiveValueDto>? Values { get; init; }
}

public record SceneDto(long RoomId, string RoomName, string SpaceType, SceneGridDto Grid, BackgroundDto? Background,
    List<SceneObjectDto> Objects, int UnplacedCount, DateTime GeneratedAt)
{
    public SceneEnvironmentDto? Environment { get; init; }
}
