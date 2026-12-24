using System.ComponentModel.DataAnnotations.Schema;

namespace Dcim.Api.Database.Entities;

[Table("makes")]
public class Make : Entity
{
    public string Name { get; set; } = "";
}

/// <summary>An equipment model in the library (table <c>models</c>).</summary>
[Table("models")]
public class ItemModel : Entity
{
    public long MakeId { get; set; }
    public string Name { get; set; } = "";
    public string? PartNumber { get; set; }
    public string ItemClass { get; set; } = ItemClasses.Server;
    public string Mounting { get; set; } = "none";         // rackable | zero_u | shelf | free_standing | none
    public int? RuHeight { get; set; }
    /// <summary>Rack-mounted: as deep as the rack, so an item blocks the other face too.</summary>
    public bool FullDepth { get; set; }
    public double? HeightMm { get; set; }
    public double? WidthMm { get; set; }
    public double? DepthMm { get; set; }
    public double? WeightKg { get; set; }
    public double? NameplateW { get; set; }
    public double? TypicalW { get; set; }
    public int? PsuCount { get; set; }
    public int? TotalU { get; set; }
    /// <summary>Day the maker stops supporting the model.</summary>
    public DateOnly? EndOfLife { get; set; }
    public string? FrontImagePath { get; set; }
    public string? RearImagePath { get; set; }
}

[Table("model_point_templates")]
public class ModelPointTemplate : Entity
{
    public long ModelId { get; set; }
    public string Name { get; set; } = "";
    public string Role { get; set; } = "other";
    public string Address { get; set; } = "";
    public string DataType { get; set; } = "float32";
    public double Scale { get; set; } = 1;
    public double Offset { get; set; }
    public string? Unit { get; set; }
    public double? DefaultLow { get; set; }
    public double? DefaultHigh { get; set; }
    public string? DefaultSeverity { get; set; }
}

[Table("model_power_port_templates")]
public class ModelPowerPortTemplate : Entity
{
    public long ModelId { get; set; }
    public string Name { get; set; } = "";
    public int PortIndex { get; set; }
    public string Kind { get; set; } = "inlet";            // inlet | outlet
    public string? Connector { get; set; }
}
