using System.Text.Json;
using Dcim.Api.Common;
using Dcim.Api.Common.Errors;
using Dcim.Api.Database;
using Dcim.Api.Database.Entities;
using FluentValidation;
using Microsoft.EntityFrameworkCore;

namespace Dcim.Api.Modules.FloorPlans;

/// <summary>Areas of a room on its floor plan: their walls or fences, and the doors in them. They are drawing only, not assets.</summary>
public sealed class FloorAreaService(DcimDbContext db, FloorPlanRules rules, IValidator<AreaWriteDto> validator)
{
    /// <summary>1 mm: sizes come from tiles and typed metres, so they may differ in the last decimals.</summary>
    public const double ToleranceM = 0.001;

    public static SceneAreaDto ToDto(FloorArea a) => new(a.Id, a.Name, a.LeftM, a.TopM, a.LengthM, a.WidthM, a.Boundary, a.RotationDeg, DoorsOf(a), FittingsOf(a));

    public async Task<SceneAreaDto> CreateAsync(long roomId, AreaWriteDto dto, CancellationToken ct)
    {
        var plan = await CheckAsync(roomId, null, dto, ct);
        var area = new FloorArea { FloorPlanId = plan.Id };
        Fill(area, dto);
        db.FloorAreas.Add(area);
        await db.SaveChangesAsync(ct);
        return ToDto(area);
    }

    public async Task<SceneAreaDto> UpdateAsync(long roomId, long areaId, AreaWriteDto dto, CancellationToken ct)
    {
        var area = await FindAsync(roomId, areaId, ct);
        await CheckAsync(roomId, areaId, dto, ct);
        Fill(area, dto);
        await db.SaveChangesAsync(ct);
        return ToDto(area);
    }

    public async Task DeleteAsync(long roomId, long areaId, CancellationToken ct)
    {
        db.FloorAreas.Remove(await FindAsync(roomId, areaId, ct));
        await db.SaveChangesAsync(ct);
    }

    private async Task<FloorArea> FindAsync(long roomId, long areaId, CancellationToken ct)
    {
        var plan = await rules.PlanAsync(roomId, ct);
        return await db.FloorAreas.FirstOrDefaultAsync(a => a.Id == areaId && a.FloorPlanId == plan.Id, ct) ?? throw ApiException.NotFound("Area", areaId);
    }

    private async Task<FloorPlan> CheckAsync(long roomId, long? areaId, AreaWriteDto dto, CancellationToken ct)
    {
        await validator.EnsureValidAsync(dto, ct);
        var plan = await rules.PlanAsync(roomId, ct);
        if (dto.LeftM + dto.LengthM > plan.LengthM + ToleranceM) throw ApiException.Invalid("lengthM", $"The area would leave the room, which is {plan.LengthM:0.###} m long.");
        if (dto.TopM + dto.WidthM > plan.WidthM + ToleranceM) throw ApiException.Invalid("widthM", $"The area would leave the room, which is {plan.WidthM:0.###} m wide.");

        // two areas side by side share one wall, so their doors must not meet either
        var others = (await db.FloorAreas.AsNoTracking().Where(a => a.FloorPlanId == plan.Id && a.Id != (areaId ?? 0)).ToListAsync(ct))
            .Where(a => a.Boundary != "none")
            .SelectMany(a => DoorsOf(a).Select(d => Opening.Of(a.LeftM, a.TopM, a.LengthM, a.WidthM, d)));
        var taken = dto.Boundary == "none" ? [] : others.ToList();
        foreach (var opening in dto.Doors.Select(d => Opening.Of(dto.LeftM, dto.TopM, dto.LengthM, dto.WidthM, d)))
        {
            if (taken.Any(opening.Meets)) throw ApiException.Invalid("doors", "Two doors would overlap.");
            taken.Add(opening);
        }
        return plan;
    }

    private static List<AreaDoorDto> DoorsOf(FloorArea a) => JsonSerializer.Deserialize<List<AreaDoorDto>>(a.Doors, JsonSerializerOptions.Web) ?? [];

    private static List<AreaFittingDto> FittingsOf(FloorArea a) => JsonSerializer.Deserialize<List<AreaFittingDto>>(a.Fittings, JsonSerializerOptions.Web) ?? [];

    private static void Fill(FloorArea area, AreaWriteDto dto)
    {
        static double Mm(double m) => Math.Round(m, 3);
        area.Name = dto.Name.Trim();
        (area.LeftM, area.TopM, area.LengthM, area.WidthM) = (Mm(dto.LeftM), Mm(dto.TopM), Mm(dto.LengthM), Mm(dto.WidthM));
        area.Boundary = dto.Boundary;
        area.RotationDeg = dto.RotationDeg;
        // The database writes JSON its own way: the text is replaced only when a door differs, so the audit log shows real changes.
        var doors = dto.Doors.ConvertAll(d => d with { AtM = Mm(d.AtM), WidthM = Mm(d.WidthM) });
        if (!DoorsOf(area).SequenceEqual(doors)) area.Doors = JsonSerializer.Serialize(doors, JsonSerializerOptions.Web);
        var fittings = dto.Fittings?.ConvertAll(f => f with { AcrossM = Mm(f.AcrossM), DownM = Mm(f.DownM) });
        if (fittings is not null && !FittingsOf(area).SequenceEqual(fittings)) area.Fittings = JsonSerializer.Serialize(fittings, JsonSerializerOptions.Web);
    }

    /// <summary>The gap a door leaves: on a line across or down the plan, <c>At</c> metres from the top or left.</summary>
    private readonly record struct Opening(bool Across, double At, double From, double To)
    {
        public static Opening Of(double left, double top, double length, double width, AreaDoorDto d)
        {
            var across = d.Side is "top" or "bottom";
            var middle = (across ? left : top) + d.AtM;
            var at = d.Side switch { "top" => top, "bottom" => top + width, "left" => left, _ => left + length };
            return new Opening(across, at, middle - d.WidthM / 2, middle + d.WidthM / 2);
        }

        public bool Meets(Opening o) => Across == o.Across && Math.Abs(At - o.At) < 0.01 && From < o.To - ToleranceM && o.From < To - ToleranceM;
    }
}

public sealed class AreaWriteValidator : AbstractValidator<AreaWriteDto>
{
    public const double MinSideM = 0.5;
    public const int MaxDoors = 40;
    public const int MaxFittings = 200;

    /// <summary>What the 2D and 3D views can draw in an area. The sizes are in web/src/modules/visualization/fittings.ts.</summary>
    public static readonly IReadOnlySet<string> FittingKinds = new HashSet<string>
    {
        "battery_cabinet", "switchboard", "fuel_tank", "fibre_frame", "desk", "video_wall", "workbench", "shelf", "trolley", "pallet", "pallet_jack",
    };

    public AreaWriteValidator()
    {
        RuleFor(x => x.Name).Must(n => !string.IsNullOrWhiteSpace(n)).WithMessage("Name is required.").MaximumLength(100);
        RuleFor(x => x.LeftM).GreaterThanOrEqualTo(0);
        RuleFor(x => x.TopM).GreaterThanOrEqualTo(0);
        RuleFor(x => x.LengthM).InclusiveBetween(MinSideM, 500).WithMessage($"Length must be between {MinSideM} and 500 m.");
        RuleFor(x => x.WidthM).InclusiveBetween(MinSideM, 500).WithMessage($"Width must be between {MinSideM} and 500 m.");
        RuleFor(x => x.Boundary).Must(b => b is "wall" or "fence" or "none").WithMessage("Border must be wall, fence or none.");
        RuleFor(x => x.RotationDeg).Must(r => r is 0 or 90 or 180 or 270).WithMessage("Rotation must be 0, 90, 180 or 270.");
        RuleFor(x => x.Doors).NotNull().Must(d => d is null || d.Count <= MaxDoors).WithMessage($"An area can have at most {MaxDoors} doors.");
        RuleFor(x => x.Fittings).Must(f => f is null || f.Count <= MaxFittings).WithMessage($"An area can have at most {MaxFittings} fittings.")
            .Must(f => f is null || f.All(Drawable)).WithMessage("A fitting has a known kind, a place in the area, and a rotation of 0, 90, 180 or 270.");
        // one rule for the whole area, so that the message belongs to "doors" and not to "doors[0]"
        RuleFor(x => x).Custom((area, c) =>
        {
            if ((area.Doors ?? []).Select(d => Problem(area, d)).FirstOrDefault(p => p is not null) is { } problem) c.AddFailure("doors", problem);
        });
    }

    private static bool Drawable(AreaFittingDto? f) =>
        f is not null && FittingKinds.Contains(f.Kind ?? "") && f.AcrossM is >= 0 and <= 500 && f.DownM is >= 0 and <= 500 && f.RotationDeg is 0 or 90 or 180 or 270;

    private static string? Problem(AreaWriteDto area, AreaDoorDto? d)
    {
        if (d is null || d.Side is not ("top" or "bottom" or "left" or "right")) return "A door is in the top, bottom, left or right side.";
        if (d.Opens is not ("in" or "out")) return "A door opens in or out.";
        if (!(d.WidthM is >= MinSideM and <= 12)) return $"A door is between {MinSideM} and 12 m wide.";
        var side = d.Side is "top" or "bottom" ? area.LengthM : area.WidthM;
        return d.AtM - d.WidthM / 2 >= -FloorAreaService.ToleranceM && d.AtM + d.WidthM / 2 <= side + FloorAreaService.ToleranceM ? null : "A door would stand past the end of its wall.";
    }
}
