using Dcim.Api.Database.Entities;
using Dcim.Api.Modules.FloorPlans;
using FluentValidation;

namespace Dcim.Api.Modules.Assets;

public sealed class ItemWriteValidator : AbstractValidator<ItemWriteDto>
{
    public ItemWriteValidator()
    {
        RuleFor(x => x.Name).NotEmpty().WithMessage("Name is required.").MaximumLength(200);
        RuleFor(x => x.ItemClass).Must(c => ItemClasses.All.Contains(c)).WithMessage("Class is required and must be a known item class.");
        RuleFor(x => x.ModelId).NotNull().WithMessage("Model is required.");
        RuleFor(x => x.LocationId).NotNull().When(x => x.CabinetId is null).WithMessage("Location is required.");
        RuleFor(x => x.Status).Must(s => ItemStatuses.All.Contains(s)).WithMessage("Unknown status.");
        RuleFor(x => x.Face).Must(f => f is null or "front" or "back").WithMessage("Face must be front or back.");
        RuleFor(x => x.Rails).Must(r => r is null or "front" or "back" or "both").WithMessage("Rails must be front, back or both.");
        RuleFor(x => x.ZeroUSide).Must(s => s is null or "left" or "right").WithMessage("Zero-U side must be left or right.");
        RuleFor(x => x.SensorPosition).Must(p => p is null or "front_top" or "front_mid" or "front_bottom" or "rear_top" or "rear_mid" or "rear_bottom" or "room")
            .WithMessage("Unknown sensor position.");
        RuleFor(x => x.UPosition).GreaterThanOrEqualTo(1).When(x => x.UPosition is not null).WithMessage("U position starts at 1.");
        RuleFor(x => x.UPosition).Null().When(x => x.CabinetId is null).WithMessage("A U position needs a rack.");
        RuleFor(x => x.CabinetId).Null().When(x => x.ItemClass == ItemClasses.Cabinet).WithMessage("A rack cannot be placed inside another rack.");
        RuleFor(x => x.Notes).MaximumLength(4000);
        RuleFor(x => x.BudgetedW).GreaterThanOrEqualTo(0).When(x => x.BudgetedW is not null);
        RuleFor(x => x.MgmtIp).Must(ip => ip is null || System.Net.IPAddress.TryParse(ip, out _)).WithMessage("Management IP is not a valid IP address.");
        RuleFor(x => x.Cabinet).Null().When(x => x.ItemClass != ItemClasses.Cabinet).WithMessage("Rack details only apply to racks.");
        RuleFor(x => x.Cabinet!.PowerLimitKw).GreaterThan(0).When(x => x.Cabinet?.PowerLimitKw is not null).WithMessage("Power limit must be greater than 0.");
        RuleFor(x => x.Cabinet!.MaxWeightKg).GreaterThan(0).When(x => x.Cabinet?.MaxWeightKg is not null).WithMessage("Max weight must be greater than 0.");
        RuleFor(x => x.Size).Custom((s, c) => SizeRules.Check(s, "size", c.AddFailure));
        RuleFor(x => x.Size).Must(s => s is null || s == new SizeDto()).When(x => x.ItemClass == ItemClasses.Sensor).WithMessage("A sensor has no size.");
        RuleFor(x => x.Power).Null().When(x => !ItemRules.HasPowerDetails(x.ItemClass)).WithMessage("Power details only apply to UPS, generators, PDUs and cooling units.");
        RuleFor(x => x.Power!.FuelUseLPerKwh).GreaterThan(0).When(x => x.Power?.FuelUseLPerKwh is not null).WithMessage("Fuel use must be greater than 0.");
        RuleFor(x => x.Power!.Phase).Must(p => p is null or 1 or 3).When(x => x.Power is not null).WithMessage("Phase must be 1 or 3.");
    }
}

public sealed class RackPositionValidator : AbstractValidator<RackPositionDto>
{
    public RackPositionValidator()
    {
        RuleFor(x => x.UPosition).GreaterThanOrEqualTo(1).When(x => x.UPosition is not null);
        RuleFor(x => x.Face).Must(f => f is null or "front" or "back").WithMessage("Face must be front or back.");
        RuleFor(x => x.Rails).Must(r => r is null or "front" or "back" or "both").WithMessage("Rails must be front, back or both.");
        RuleFor(x => x.ZeroUSide).Must(s => s is null or "left" or "right").WithMessage("Zero-U side must be left or right.");
    }
}

public sealed class CloneValidator : AbstractValidator<CloneDto>
{
    public CloneValidator() => RuleFor(x => x.Count).InclusiveBetween(1, 50);
}

public sealed class BulkPatchValidator : AbstractValidator<BulkPatchDto>
{
    public BulkPatchValidator()
    {
        RuleFor(x => x.Ids).NotEmpty().Must(ids => ids.Count <= 1000).WithMessage("Between 1 and 1000 items at a time.");
        RuleFor(x => x.Changes).NotNull();
        RuleFor(x => x.Changes.Status).Must(s => s is null || ItemStatuses.All.Contains(s)).WithMessage("Unknown status.");
        RuleFor(x => x.Changes).Must(c => c is null || c.Status != null || c.Owner != null || c.Department != null || c.Customer != null || c.Function != null || c.Vendor != null)
            .WithMessage("Nothing to change.");
    }
}

public static class ItemRules
{
    /// <summary>Has a rating. A cooling unit has only the kW: the heat it takes away.</summary>
    public static bool HasPowerDetails(string itemClass) =>
        itemClass is ItemClasses.Ups or ItemClasses.Generator or ItemClasses.FloorPdu or ItemClasses.RackPdu or ItemClasses.Crac;

    /// <summary>Statuses that take an item out of its rack.</summary>
    public static bool IsOffFloor(string status) => status is ItemStatuses.Storage or ItemStatuses.Archived;

    /// <summary>Admin-defined required fields are stored as column names; these are the ones an admin can require.</summary>
    public static readonly Dictionary<string, Func<ItemWriteDto, object?>> RequirableFields = new()
    {
        ["alias"] = d => d.Alias, ["serial_no"] = d => d.SerialNo, ["asset_tag"] = d => d.AssetTag,
        ["function"] = d => d.Function, ["owner"] = d => d.Owner, ["department"] = d => d.Department,
        ["customer"] = d => d.Customer, ["hostname"] = d => d.Hostname, ["mgmt_ip"] = d => d.MgmtIp,
        ["budgeted_w"] = d => d.BudgetedW, ["po_no"] = d => d.PoNo, ["purchase_date"] = d => d.PurchaseDate,
        ["install_date"] = d => d.InstallDate, ["warranty_expiry"] = d => d.WarrantyExpiry, ["vendor"] = d => d.Vendor,
        ["cabinet_id"] = d => d.CabinetId, ["u_position"] = d => d.UPosition,
    };

    private static readonly Dictionary<string, string> FieldLabels = new()
    {
        ["serial_no"] = "Serial number", ["mgmt_ip"] = "Management IP", ["budgeted_w"] = "Budgeted power (W)",
        ["po_no"] = "PO number", ["cabinet_id"] = "Rack", ["u_position"] = "U position",
    };

    /// <summary>"serial_no" → "Serial number", "asset_tag" → "Asset tag".</summary>
    public static string FieldLabel(string field) =>
        FieldLabels.GetValueOrDefault(field) ?? char.ToUpperInvariant(field[0]) + field[1..].Replace('_', ' ');
}
