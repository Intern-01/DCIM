using Dcim.Api.Database.Entities;
using FluentValidation;

namespace Dcim.Api.Modules.Models;

public static class ModelRules
{
    public static readonly string[] Mountings = ["rackable", "zero_u", "shelf", "free_standing", "none"];
    public static readonly string[] DataTypes = ["int16", "uint16", "int32", "uint32", "float32", "counter", "gauge", "real", "enum"];
    public const int DefaultCabinetU = 42;
}

public sealed class MakeWriteValidator : AbstractValidator<MakeWriteDto>
{
    public MakeWriteValidator() => RuleFor(x => x.Name).NotEmpty().MaximumLength(100);
}

public sealed class ModelWriteValidator : AbstractValidator<ModelWriteDto>
{
    public ModelWriteValidator()
    {
        RuleFor(x => x.MakeId).GreaterThan(0);
        RuleFor(x => x.Name).NotEmpty().MaximumLength(200);
        RuleFor(x => x.PartNumber).MaximumLength(100);
        RuleFor(x => x.ItemClass).Must(c => ItemClasses.All.Contains(c)).WithMessage("Unknown item class.");
        RuleFor(x => x.Mounting).Must(m => ModelRules.Mountings.Contains(m)).WithMessage("Mounting must be rackable, zero_u, shelf, free_standing or none.");
        RuleFor(x => x.RuHeight).NotNull().InclusiveBetween(1, 60).When(x => x.Mounting == "rackable")
            .WithMessage("Rack-mounted models need a height of 1–60 U.");
        RuleFor(x => x.TotalU).InclusiveBetween(1, 60).When(x => x.TotalU is not null);
        RuleFor(x => x.Mounting).Equal("free_standing").When(x => x.ItemClass == ItemClasses.Cabinet)
            .WithMessage("Racks are free-standing.");
        RuleFor(x => x.WeightKg).GreaterThanOrEqualTo(0).When(x => x.WeightKg is not null);
        RuleFor(x => x.NameplateW).GreaterThanOrEqualTo(0).When(x => x.NameplateW is not null);
        RuleFor(x => x.TypicalW).GreaterThanOrEqualTo(0).When(x => x.TypicalW is not null);
        RuleFor(x => x.PsuCount).InclusiveBetween(0, 16).When(x => x.PsuCount is not null);
    }
}

public sealed class PointTemplateValidator : AbstractValidator<PointTemplateDto>
{
    public PointTemplateValidator()
    {
        RuleFor(x => x.Name).NotEmpty().MaximumLength(100);
        RuleFor(x => x.Role).NotEmpty();
        RuleFor(x => x.Address).NotEmpty().MaximumLength(200);
        RuleFor(x => x.DataType).Must(d => ModelRules.DataTypes.Contains(d)).WithMessage("Unknown data type.");
        RuleFor(x => x.Scale).NotEqual(0);
        RuleFor(x => x.DefaultSeverity).Must(s => s is null or "critical" or "warning").WithMessage("Severity must be critical or warning.");
        RuleFor(x => x.DefaultHigh).GreaterThan(x => x.DefaultLow).When(x => x.DefaultLow is not null && x.DefaultHigh is not null)
            .WithMessage("High limit must be above the low limit.");
    }
}

public sealed class PowerPortTemplateValidator : AbstractValidator<PowerPortTemplateDto>
{
    public PowerPortTemplateValidator()
    {
        RuleFor(x => x.Name).NotEmpty().MaximumLength(50);
        RuleFor(x => x.PortIndex).GreaterThanOrEqualTo(1);
        RuleFor(x => x.Kind).Must(k => k is "inlet" or "outlet").WithMessage("Kind must be inlet or outlet.");
    }
}
