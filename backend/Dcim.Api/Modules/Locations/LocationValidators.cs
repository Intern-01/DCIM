using FluentValidation;

namespace Dcim.Api.Modules.Locations;

public static class LocationLevels
{
    public static readonly string[] Ordered = ["site", "building", "floor", "room"];
    public static int Rank(string level) => Array.IndexOf(Ordered, level);
}

public sealed class LocationWriteValidator : AbstractValidator<LocationWriteDto>
{
    public LocationWriteValidator()
    {
        RuleFor(x => x.Code).NotEmpty().MaximumLength(40);
        RuleFor(x => x.Name).NotEmpty().MaximumLength(200);
        RuleFor(x => x.Level).Must(l => LocationLevels.Ordered.Contains(l)).WithMessage("Level must be site, building, floor or room.");
        RuleFor(x => x.SpaceType).Must(s => s is "white" or "grey" or "other").WithMessage("Space type must be white, grey or other.");
        RuleFor(x => x.Status).Must(s => s is "active" or "inactive").WithMessage("Status must be active or inactive.");
        RuleFor(x => x.Timezone).NotEmpty().Must(BeTimezone).WithMessage("Unknown time zone.");
        RuleFor(x => x.ParentId).Null().When(x => x.Level == "site").WithMessage("A site cannot have a parent.");
        RuleFor(x => x.ParentId).NotNull().When(x => x.Level != "site").WithMessage("Buildings, floors and rooms need a parent.");
        RuleFor(x => x.Latitude).InclusiveBetween(-90, 90).When(x => x.Latitude is not null);
        RuleFor(x => x.Longitude).InclusiveBetween(-180, 180).When(x => x.Longitude is not null);
        RuleFor(x => x.AreaM2).GreaterThan(0).When(x => x.AreaM2 is not null);
        // a room needs its size: its floor plan is made from it
        RuleFor(x => x.LengthM).Cascade(CascadeMode.Stop).NotNull().WithMessage("Length is required.")
            .InclusiveBetween(1, 500).WithMessage("Length must be between 1 and 500 m.").When(x => x.Level == "room");
        RuleFor(x => x.WidthM).Cascade(CascadeMode.Stop).NotNull().WithMessage("Width is required.")
            .InclusiveBetween(1, 500).WithMessage("Width must be between 1 and 500 m.").When(x => x.Level == "room");
        RuleFor(x => x.LengthM).GreaterThan(0).When(x => x.LengthM is not null && x.Level != "room");
        RuleFor(x => x.WidthM).GreaterThan(0).When(x => x.WidthM is not null && x.Level != "room");
        RuleFor(x => x.PowerCapacityKw).GreaterThanOrEqualTo(0).When(x => x.PowerCapacityKw is not null);
        RuleFor(x => x.CoolingCapacityKw).GreaterThanOrEqualTo(0).When(x => x.CoolingCapacityKw is not null);
    }

    private static bool BeTimezone(string tz) => TimeZoneInfo.TryFindSystemTimeZoneById(tz, out _);
}

public sealed class RowWriteValidator : AbstractValidator<RowWriteDto>
{
    public RowWriteValidator()
    {
        RuleFor(x => x.Name).NotEmpty().MaximumLength(40);
        RuleFor(x => x.AisleType).Must(a => a is "hot" or "cold" or "none").WithMessage("Aisle type must be hot, cold or none.");
    }
}
