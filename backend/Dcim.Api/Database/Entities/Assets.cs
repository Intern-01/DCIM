using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace Dcim.Api.Database.Entities;

[Table("items")]
public class Item : Entity
{
    public string Name { get; set; } = "";
    public string? Alias { get; set; }
    public string ItemClass { get; set; } = ItemClasses.Server;
    public long? ModelId { get; set; }
    public long LocationId { get; set; }
    public long? CabinetId { get; set; }
    public int? UPosition { get; set; }
    public string? Face { get; set; }                      // front | back
    public string? Rails { get; set; }                     // front | back | both
    public string? ZeroUSide { get; set; }                 // left | right
    public string? SensorPosition { get; set; }
    /// <summary>Top-left corner on the floor plan in tiles. Not always whole: an 800 mm rack on 600 mm tiles ends between two lines.</summary>
    public double? GridCol { get; set; }
    public double? GridRow { get; set; }
    /// <summary>Own size; null = the size of the model.</summary>
    public double? WidthMm { get; set; }
    public double? DepthMm { get; set; }
    public double? HeightMm { get; set; }
    public int RotationDeg { get; set; }
    public string? SerialNo { get; set; }
    public string? AssetTag { get; set; }
    public string? Function { get; set; }
    public string? Owner { get; set; }
    public string? Department { get; set; }
    public string? Customer { get; set; }
    public string? Hostname { get; set; }
    public string? MgmtIp { get; set; }
    public double? BudgetedW { get; set; }
    public string Status { get; set; } = ItemStatuses.Planned;
    public string? PoNo { get; set; }
    public DateOnly? PurchaseDate { get; set; }
    public DateOnly? InstallDate { get; set; }
    public DateOnly? WarrantyExpiry { get; set; }
    public string? Vendor { get; set; }
    public string? Notes { get; set; }
    /// <summary>Admin-defined field values as a JSON object (jsonb).</summary>
    public string CustomFields { get; set; } = "{}";
}

[Table("cabinet_details")]
public class CabinetDetail : ITimestamped
{
    [Key] public long ItemId { get; set; }
    public int TotalU { get; set; } = 42;
    public double? MaxWeightKg { get; set; }
    public double? PowerLimitKw { get; set; }
    public long? RowId { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }
}

[Table("power_equipment_details")]
public class PowerEquipmentDetail : ITimestamped
{
    [Key] public long ItemId { get; set; }
    public double? RatingKva { get; set; }
    public double? RatingKw { get; set; }
    public double? InputVoltage { get; set; }
    public double? OutputVoltage { get; set; }
    public int? Phase { get; set; }
    public string? RedundancyGroup { get; set; }
    public double? FuelTankL { get; set; }
    /// <summary>Litres a generator burns per kWh; null = the usual figure.</summary>
    public double? FuelUseLPerKwh { get; set; }
    public double? RatingA { get; set; }
    public bool Metered { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }
}

[Table("power_ports")]
public class PowerPort : Entity
{
    public long ItemId { get; set; }
    public string Name { get; set; } = "";
    public int PortIndex { get; set; }
    public string Kind { get; set; } = "inlet";
    public string? Connector { get; set; }
    public double? BudgetedW { get; set; }
}

[Table("power_links")]
public class PowerLink : Entity
{
    public long SourceItemId { get; set; }
    public long? SourcePortId { get; set; }
    public long LoadItemId { get; set; }
    public long? LoadPortId { get; set; }
    public string Feed { get; set; } = "A";                // A | B
    public string Status { get; set; } = "installed";      // planned | installed
}

[Table("reservations")]
public class Reservation : Entity
{
    public long CabinetId { get; set; }
    public int UFrom { get; set; }
    public int UTo { get; set; }
    public string Face { get; set; } = "front";
    public string? ReservedFor { get; set; }
    public string? RequestedBy { get; set; }
    public DateTime? ExpiresAt { get; set; }
}

[Table("attachments")]
public class Attachment : Entity
{
    public string OwnerType { get; set; } = "item";        // item | location
    public long OwnerId { get; set; }
    public string FileName { get; set; } = "";
    public string StoredPath { get; set; } = "";
    public string? ContentType { get; set; }
    public long? SizeBytes { get; set; }
    public string Kind { get; set; } = "other";
    public string? Description { get; set; }
    public string? UploadedBy { get; set; }
}

[Table("custom_field_defs")]
public class CustomFieldDef : Entity
{
    public string Label { get; set; } = "";
    public string FieldType { get; set; } = "text";
    /// <summary>JSON array of options for select fields (jsonb).</summary>
    public string? Options { get; set; }
    public string[] ItemClasses { get; set; } = [];
    public bool IsRequired { get; set; }
    public bool IsUnique { get; set; }
    public int DisplayOrder { get; set; }
}

[Table("picklists")]
public class Picklist : Entity
{
    public string ListType { get; set; } = "";
    public string Value { get; set; } = "";
    public int SortOrder { get; set; }
}

[Table("required_fields")]
public class RequiredField : Entity
{
    public string ItemClass { get; set; } = "";
    public string FieldName { get; set; } = "";
}
