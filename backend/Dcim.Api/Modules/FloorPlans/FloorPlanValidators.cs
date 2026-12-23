using FluentValidation;

namespace Dcim.Api.Modules.FloorPlans;

public sealed class FloorPlanWriteValidator : AbstractValidator<FloorPlanWriteDto>
{
    public const int MaxTiles = 400;

    public FloorPlanWriteValidator()
    {
        RuleFor(x => x.LengthM).InclusiveBetween(1, 500).WithMessage("Length must be between 1 and 500 m.");
        RuleFor(x => x.WidthM).InclusiveBetween(1, 500).WithMessage("Width must be between 1 and 500 m.");
        RuleFor(x => x.TileSizeM).InclusiveBetween(0.3, 1.5).WithMessage("Tile size must be between 0.3 and 1.5 m (usually 0.6).");
        RuleFor(x => x).Must(x => FloorPlanGeometry.GridCount(x.LengthM, x.TileSizeM) <= MaxTiles && FloorPlanGeometry.GridCount(x.WidthM, x.TileSizeM) <= MaxTiles)
            .When(x => x.TileSizeM > 0).WithName("tileSizeM").WithMessage($"The grid can have at most {MaxTiles} tiles per side. Use bigger tiles.");
        RuleFor(x => x.OriginCorner).Must(c => c is "top_left" or "top_right" or "bottom_left" or "bottom_right")
            .WithMessage("Origin corner must be top_left, top_right, bottom_left or bottom_right.");
        RuleFor(x => x.BackgroundOpacity).InclusiveBetween(0, 1);
        RuleFor(x => x.CalibDistanceM).GreaterThan(0).When(x => x.CalibDistanceM is not null).WithMessage("Calibration distance must be more than 0 m.");
        RuleFor(x => x).Must(x => new[] { x.CalibX1, x.CalibY1, x.CalibX2, x.CalibY2, x.CalibDistanceM }.All(v => v is null) ||
                                  new[] { x.CalibX1, x.CalibY1, x.CalibX2, x.CalibY2, x.CalibDistanceM }.All(v => v is not null))
            .WithName("calibDistanceM").WithMessage("Calibration needs both points and the real distance between them.");
    }
}

public static class SizeRules
{
    /// <summary>50 m: longer than any equipment, short enough to catch a value typed in the wrong unit.</summary>
    public const double MaxMm = 50_000;

    public static void Check(SizeDto? size, string prefix, Action<string, string> fail)
    {
        foreach (var (field, name, value) in new[] { ("widthMm", "Width", size?.WidthMm), ("depthMm", "Depth", size?.DepthMm), ("heightMm", "Height", size?.HeightMm) })
            if (value is <= 0 or > MaxMm) fail($"{prefix}.{field}", $"{name} must be between 1 and {MaxMm:0} mm.");
    }
}

public sealed class PlacementWriteValidator : AbstractValidator<PlacementWriteDto>
{
    public PlacementWriteValidator()
    {
        RuleFor(x => x).Must(x => (x.ItemId is null) != (x.NewItem is null)).WithName("itemId")
            .WithMessage("Pick an existing asset (itemId) or describe a new one (newItem), not both.");
        RuleFor(x => x.GridCol).GreaterThanOrEqualTo(0);
        RuleFor(x => x.GridRow).GreaterThanOrEqualTo(0);
        RuleFor(x => x.RotationDeg).Must(r => r is 0 or 90 or 180 or 270).WithMessage("Rotation must be 0, 90, 180 or 270.");
        When(x => x.NewItem is not null, () =>
        {
            RuleFor(x => x.NewItem!.Name).NotEmpty().MaximumLength(100).OverridePropertyName("newItem.name").WithMessage("Name is required.");
            RuleFor(x => x.NewItem!.ModelId).GreaterThan(0).OverridePropertyName("newItem.modelId").WithMessage("Model is required.");
            RuleFor(x => x.NewItem!.PowerLimitKw).GreaterThan(0).When(x => x.NewItem!.PowerLimitKw is not null).OverridePropertyName("newItem.powerLimitKw");
            RuleFor(x => x.NewItem!.Size).Custom((s, c) => SizeRules.Check(s, "newItem.size", c.AddFailure));
        });
    }
}
