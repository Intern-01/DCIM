namespace Dcim.Api.Modules.Models;

public record MakeDto(long Id, string Name, int ModelCount);
public record MakeWriteDto(string Name);

public record ModelWriteDto(
    long MakeId, string Name, string ItemClass, string Mounting = "none", int? RuHeight = null,
    double? HeightMm = null, double? WidthMm = null, double? DepthMm = null, double? WeightKg = null,
    double? NameplateW = null, double? TypicalW = null, int? PsuCount = null, int? TotalU = null,
    bool FullDepth = false, string? PartNumber = null, DateOnly? EndOfLife = null);

public record PointTemplateDto(
    long? Id, string Name, string Role, string Address, string DataType, double Scale = 1, double Offset = 0,
    string? Unit = null, double? DefaultLow = null, double? DefaultHigh = null, string? DefaultSeverity = null);

public record PowerPortTemplateDto(long? Id, string Name, int PortIndex, string Kind, string? Connector = null);
