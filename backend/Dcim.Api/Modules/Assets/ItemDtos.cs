using System.Text.Json;
using Dcim.Api.Modules.FloorPlans;

namespace Dcim.Api.Modules.Assets;

/// <summary>Create/update body for an item. Custom field values are keyed by custom field id ("12": "value").</summary>
public record ItemWriteDto
{
    public string Name { get; init; } = "";
    public string? Alias { get; init; }
    public string ItemClass { get; init; } = "";
    public long? ModelId { get; init; }
    /// <summary>Room (or other location that can contain assets). Ignored when the item is placed in a cabinet.</summary>
    public long? LocationId { get; init; }
    public long? CabinetId { get; init; }
    /// <summary>Lowest U the item occupies (1 = bottom of the rack).</summary>
    public int? UPosition { get; init; }
    public string? Face { get; init; }
    public string? Rails { get; init; }
    public string? ZeroUSide { get; init; }
    public string? SensorPosition { get; init; }
    public string? SerialNo { get; init; }
    public string? AssetTag { get; init; }
    public string? Function { get; init; }
    public string? Owner { get; init; }
    public string? Department { get; init; }
    public string? Customer { get; init; }
    public string? Hostname { get; init; }
    public string? MgmtIp { get; init; }
    public double? BudgetedW { get; init; }
    public string Status { get; init; } = "planned";
    public string? PoNo { get; init; }
    public DateOnly? PurchaseDate { get; init; }
    public DateOnly? InstallDate { get; init; }
    public DateOnly? WarrantyExpiry { get; init; }
    public string? Vendor { get; init; }
    public string? Notes { get; init; }
    /// <summary>Own size; empty parts follow the model.</summary>
    public SizeDto? Size { get; init; }
    public Dictionary<string, JsonElement>? CustomFields { get; init; }
    /// <summary>Cabinets only.</summary>
    public CabinetWriteDto? Cabinet { get; init; }
    /// <summary>UPS, generator, floor PDU and rack PDU only.</summary>
    public PowerDetailsDto? Power { get; init; }
}

public record CabinetWriteDto(long? RowId = null, double? MaxWeightKg = null, double? PowerLimitKw = null);

public record CabinetDetailsDto(int TotalU, long? RowId, string? RowName, double? MaxWeightKg, double? PowerLimitKw);

public record PowerDetailsDto(
    double? RatingKva = null, double? RatingKw = null, double? InputVoltage = null, double? OutputVoltage = null,
    int? Phase = null, string? RedundancyGroup = null, double? FuelTankL = null, double? RatingA = null, bool Metered = false, double? FuelUseLPerKwh = null);

public record PowerPortDto(long Id, string Name, int PortIndex, string Kind, string? Connector, double? BudgetedW);

public record ItemDto
{
    public long Id { get; init; }
    public string Name { get; init; } = "";
    public string? Alias { get; init; }
    public string ItemClass { get; init; } = "";
    public long? ModelId { get; init; }
    public string? ModelName { get; init; }
    public string? MakeName { get; init; }
    public string? Mounting { get; init; }
    public int? RuHeight { get; init; }
    /// <summary>Size in effect: the own size, else the model's.</summary>
    public double? WidthMm { get; init; }
    public double? HeightMm { get; init; }
    public double? DepthMm { get; init; }
    public SizeDto Size { get; init; } = new();
    public SizeDto ModelSize { get; init; } = new();
    public long LocationId { get; init; }
    public string LocationPath { get; init; } = "";
    public long? CabinetId { get; init; }
    public string? CabinetName { get; init; }
    public int? UPosition { get; init; }
    public string? Face { get; init; }
    public string? Rails { get; init; }
    public string? ZeroUSide { get; init; }
    public string? SensorPosition { get; init; }
    public double? GridCol { get; init; }
    public double? GridRow { get; init; }
    public int RotationDeg { get; init; }
    public string? SerialNo { get; init; }
    public string? AssetTag { get; init; }
    public string? Function { get; init; }
    public string? Owner { get; init; }
    public string? Department { get; init; }
    public string? Customer { get; init; }
    public string? Hostname { get; init; }
    public string? MgmtIp { get; init; }
    public double? BudgetedW { get; init; }
    public string Status { get; init; } = "";
    public string? PoNo { get; init; }
    public DateOnly? PurchaseDate { get; init; }
    public DateOnly? InstallDate { get; init; }
    public DateOnly? WarrantyExpiry { get; init; }
    public string? Vendor { get; init; }
    public string? Notes { get; init; }
    public JsonElement CustomFields { get; init; }
    public CabinetDetailsDto? Cabinet { get; init; }
    public PowerDetailsDto? Power { get; init; }
    public List<PowerPortDto> PowerPorts { get; init; } = [];
    public int ContentCount { get; init; }
    public int AttachmentCount { get; init; }
    public DateTime CreatedAt { get; init; }
    public DateTime? UpdatedAt { get; init; }
}

/// <summary>One row of the assets list (sortable by any property name).</summary>
public sealed class ItemListDto
{
    public long Id { get; set; }
    public string Name { get; set; } = "";
    public string ItemClass { get; set; } = "";
    public string Status { get; set; } = "";
    public string? MakeName { get; set; }
    public string? ModelName { get; set; }
    public int? RuHeight { get; set; }
    public long LocationId { get; set; }
    public string LocationPath { get; set; } = "";
    public long? CabinetId { get; set; }
    public string? CabinetName { get; set; }
    /// <summary>Row of the cabinet: its own for a cabinet, the holding cabinet's for an item in one.</summary>
    public string? RowName { get; set; }
    /// <summary>Cabinets, in the by-location list only: U that hold an item, and the height of the cabinet.</summary>
    public int? UsedU { get; set; }
    public int? TotalU { get; set; }
    /// <summary>Cabinets, in the by-location list only: power measured by its rack PDUs, budgeted for its contents, and its limit.</summary>
    public double? MeasuredKw { get; set; }
    public double? BudgetedKw { get; set; }
    public double? PowerLimitKw { get; set; }
    public int? UPosition { get; set; }
    public string? Face { get; set; }
    public string? SerialNo { get; set; }
    public string? AssetTag { get; set; }
    public string? Hostname { get; set; }
    public string? MgmtIp { get; set; }
    public string? Customer { get; set; }
    public string? Department { get; set; }
    public string? Owner { get; set; }
    public double? BudgetedW { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }
}

/// <summary>Everything the filter matches, for the grouped assets page. <c>Total</c> is larger than the number of items when the list was cut short.</summary>
public record PlacedItemsDto(IReadOnlyList<ItemListDto> Items, int Total);

/// <summary><c>ItemClass</c> is a class, or <see cref="Devices"/> for everything but racks.</summary>
public record ItemFilter(string? Search, string? ItemClass, string? Status, long? LocationId, long? CabinetId)
{
    public const string Devices = "device";
}

public record RackPositionDto(long? CabinetId, int? UPosition, string? Face = "front", string? Rails = null, string? ZeroUSide = null);

public record CloneDto(int Count = 1, bool WithContents = false);

/// <summary>Fields that can be changed on many items at once. Null = leave unchanged.</summary>
public record BulkChangesDto(string? Status = null, string? Owner = null, string? Department = null, string? Customer = null,
    string? Function = null, string? Vendor = null);

public record BulkPatchDto(List<long> Ids, BulkChangesDto Changes);

public record BulkResultDto(int Updated);

public record HistoryEntryDto(DateTime Ts, string Username, string Action, string EntityType, string? Field, string? OldValue, string? NewValue);

public record AttachmentDto(long Id, string FileName, string? ContentType, long? SizeBytes, string Kind, string? Description, string? UploadedBy, DateTime CreatedAt);
