using Dcim.Api.Common;
using Dcim.Api.Common.Errors;
using Dcim.Api.Database;
using Dcim.Api.Database.Entities;
using FluentValidation;
using Microsoft.EntityFrameworkCore;

namespace Dcim.Api.Modules.Racks;

public sealed class RackService(DcimDbContext db, TimeProvider clock, Dcim.Api.Modules.Telemetry.DerivedValues derived)
{
    /// <summary>Volts used to turn budgeted watts into amps until measured values exist.</summary>
    public const double NominalVoltage = 230;
    public const double BtuPerWatt = 3.412;
    private static readonly string[] Passive = [ItemClasses.Passive];

    public async Task<ElevationDto> ElevationAsync(long cabinetId, CancellationToken ct)
    {
        var (cabinet, details, rowName) = await LoadCabinetAsync(cabinetId, ct);
        var contents = await ContentsAsync(cabinetId, ct);
        var reservations = await ReservationsAsync(cabinetId, ct);
        var live = (await derived.RacksAsync([cabinetId], ct)).GetValueOrDefault(cabinetId);
        var summary = Summarize(cabinet, details, contents, reservations, live);
        var index = await LocationIndex.LoadAsync(db, ct);
        var size = await db.Models.AsNoTracking().Where(m => m.Id == cabinet.ModelId).Select(m => new { m.WidthMm, m.DepthMm }).FirstOrDefaultAsync(ct);
        return Elevation(cabinet, index.Path(cabinet.LocationId), rowName, contents, reservations, summary) with
            { WidthMm = cabinet.WidthMm ?? size?.WidthMm, DepthMm = cabinet.DepthMm ?? size?.DepthMm };
    }

    /// <summary>The racks beside this one, itself included, in a fixed number of queries.</summary>
    public async Task<RackRowDto> RowAsync(long cabinetId, CancellationToken ct)
    {
        var (cabinet, details, rowName) = await LoadCabinetAsync(cabinetId, ct);
        var rowId = details?.RowId;
        var cabinets = await (rowId is null
            ? db.Items.AsNoTracking().Where(i => i.ItemClass == ItemClasses.Cabinet && i.LocationId == cabinet.LocationId && !db.CabinetDetails.Any(d => d.ItemId == i.Id && d.RowId != null))
            : db.Items.AsNoTracking().Where(i => i.ItemClass == ItemClasses.Cabinet && db.CabinetDetails.Any(d => d.ItemId == i.Id && d.RowId == rowId))).ToListAsync(ct);
        var ids = cabinets.Select(c => c.Id).ToList();
        var path = (await LocationIndex.LoadAsync(db, ct)).Path(cabinet.LocationId);
        var all = await LoadManyAsync(ids, ct);
        var live = await derived.RacksAsync(ids, ct);
        return new RackRowDto(rowName, path, [.. cabinets.OrderBy(c => c.Name).Select(c =>
        {
            var contents = all.Contents[c.Id].ToList();
            var reservations = all.Reservations[c.Id].ToList();
            return Elevation(c, path, rowName, contents, reservations, Summarize(c, all.Details.GetValueOrDefault(c.Id), contents, reservations, live.GetValueOrDefault(c.Id)));
        })]);
    }

    private static ElevationDto Elevation(Item cabinet, string path, string? rowName, List<ElevationItemDto> contents, List<ReservationDto> reservations, RackSummaryDto summary) =>
        new(cabinet.Id, cabinet.Name, path, rowName, summary.TotalU,
            contents.Where(c => c.UPosition is not null && c.Mounting != "zero_u").OrderByDescending(c => c.UPosition).ToList(),
            contents.Where(c => c.Mounting == "zero_u").OrderBy(c => c.ZeroUSide).ThenBy(c => c.Name).ToList(),
            contents.Where(c => c.UPosition is null && c.Mounting != "zero_u").OrderBy(c => c.Name).ToList(),
            reservations, summary) { Status = cabinet.Status };

    public async Task<RackSummaryDto> SummaryAsync(long cabinetId, CancellationToken ct)
    {
        var (cabinet, details, _) = await LoadCabinetAsync(cabinetId, ct);
        var live = (await derived.RacksAsync([cabinetId], ct)).GetValueOrDefault(cabinetId);
        return Summarize(cabinet, details, await ContentsAsync(cabinetId, ct), await ReservationsAsync(cabinetId, ct), live);
    }

    /// <summary>Summaries of many racks in a fixed number of queries, however many racks there are.</summary>
    public async Task<Dictionary<long, RackSummaryDto>> SummariesAsync(IReadOnlyCollection<long> cabinetIds,
        IReadOnlyDictionary<long, Dcim.Api.Modules.Telemetry.RackLive> live, CancellationToken ct)
    {
        if (cabinetIds.Count == 0) return [];
        var cabinets = await db.Items.AsNoTracking().Where(i => cabinetIds.Contains(i.Id)).ToListAsync(ct);
        var all = await LoadManyAsync(cabinetIds, ct);
        return cabinets.ToDictionary(c => c.Id, c => Summarize(c, all.Details.GetValueOrDefault(c.Id), all.Contents[c.Id].ToList(), all.Reservations[c.Id].ToList(),
            live.GetValueOrDefault(c.Id)));
    }

    private sealed record Many(Dictionary<long, CabinetDetail> Details, ILookup<long, ElevationItemDto> Contents, ILookup<long, ReservationDto> Reservations);

    private async Task<Many> LoadManyAsync(IReadOnlyCollection<long> cabinetIds, CancellationToken ct)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        var details = await db.CabinetDetails.AsNoTracking().Where(c => cabinetIds.Contains(c.ItemId)).ToDictionaryAsync(c => c.ItemId, ct);
        var contents = (await ContentsQuery(i => i.CabinetId != null && cabinetIds.Contains(i.CabinetId.Value)).ToListAsync(ct)).ToLookup(c => c.CabinetId, c => c.Item);
        var reservations = (await db.Reservations.AsNoTracking().Where(r => cabinetIds.Contains(r.CabinetId))
                .Select(r => new { r.CabinetId, Dto = new ReservationDto(r.Id, r.UFrom, r.UTo, r.Face, r.ReservedFor, r.RequestedBy, r.ExpiresAt, r.ExpiresAt != null && r.ExpiresAt <= now) })
                .ToListAsync(ct)).ToLookup(r => r.CabinetId, r => r.Dto);
        return new Many(details, contents, reservations);
    }

    public async Task<List<ReservationDto>> ReservationsAsync(long cabinetId, CancellationToken ct)
    {
        await LoadCabinetAsync(cabinetId, ct);
        var now = clock.GetUtcNow().UtcDateTime;
        return await db.Reservations.AsNoTracking().Where(r => r.CabinetId == cabinetId).OrderByDescending(r => r.UFrom)
            .Select(r => new ReservationDto(r.Id, r.UFrom, r.UTo, r.Face, r.ReservedFor, r.RequestedBy, r.ExpiresAt, r.ExpiresAt != null && r.ExpiresAt <= now))
            .ToListAsync(ct);
    }

    /// <summary>Reserve a free U range (no item and no other live reservation on that face).</summary>
    public async Task<ReservationDto> ReserveAsync(long cabinetId, ReservationWriteDto dto, IValidator<ReservationWriteDto> validator, CancellationToken ct)
    {
        await validator.EnsureValidAsync(dto, ct);
        await LoadCabinetAsync(cabinetId, ct);
        var totalU = await new RackRules(db).TotalUAsync(cabinetId, ct);
        if (dto.UTo > totalU) throw ApiException.Invalid("uTo", $"The rack has {totalU}U.");
        var face = new HashSet<string> { dto.Face };

        foreach (var c in (await ContentsAsync(cabinetId, ct)).Where(c => c.UPosition is not null && c.Mounting == "rackable"))
        {
            var top = c.UPosition!.Value + c.RuHeight - 1;
            if (c.UPosition <= dto.UTo && top >= dto.UFrom && RackRules.Faces(c.Face, c.Rails, c.FullDepth).Overlaps(face))
                throw ApiException.Conflict($"U{dto.UFrom}–U{dto.UTo} overlaps {c.Name} (U{c.UPosition}–U{top}).");
        }
        var now = clock.GetUtcNow().UtcDateTime;
        if (await db.Reservations.AnyAsync(r => r.CabinetId == cabinetId && r.Face == dto.Face && r.UFrom <= dto.UTo && r.UTo >= dto.UFrom
                                                && (r.ExpiresAt == null || r.ExpiresAt > now), ct))
            throw ApiException.Conflict($"U{dto.UFrom}–U{dto.UTo} overlaps an existing reservation.");

        var r = new Reservation
        {
            CabinetId = cabinetId, UFrom = dto.UFrom, UTo = dto.UTo, Face = dto.Face, ReservedFor = dto.ReservedFor,
            RequestedBy = dto.RequestedBy, ExpiresAt = dto.ExpiresAt?.ToUniversalTime(),
        };
        db.Reservations.Add(r);
        await db.SaveChangesAsync(ct);
        return new ReservationDto(r.Id, r.UFrom, r.UTo, r.Face, r.ReservedFor, r.RequestedBy, r.ExpiresAt, false);
    }

    public async Task DeleteReservationAsync(long id, CancellationToken ct)
    {
        var r = await db.Reservations.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw ApiException.NotFound("Reservation", id);
        db.Reservations.Remove(r);
        await db.SaveChangesAsync(ct);
    }

    // ---- helpers ----
    private async Task<(Item Cabinet, CabinetDetail? Details, string? RowName)> LoadCabinetAsync(long cabinetId, CancellationToken ct)
    {
        var cabinet = await db.Items.AsNoTracking().FirstOrDefaultAsync(i => i.Id == cabinetId, ct) ?? throw ApiException.NotFound("Rack", cabinetId);
        if (cabinet.ItemClass != ItemClasses.Cabinet) throw ApiException.Invalid("id", $"{cabinet.Name} is not a rack.");
        var details = await db.CabinetDetails.AsNoTracking().FirstOrDefaultAsync(c => c.ItemId == cabinetId, ct);
        var rowName = details?.RowId is { } rowId ? await db.Rows.Where(r => r.Id == rowId).Select(r => r.Name).FirstOrDefaultAsync(ct) : null;
        return (cabinet, details, rowName);
    }

    private sealed record Content(long CabinetId, ElevationItemDto Item);

    private async Task<List<ElevationItemDto>> ContentsAsync(long cabinetId, CancellationToken ct) =>
        [.. (await ContentsQuery(i => i.CabinetId == cabinetId).ToListAsync(ct)).Select(c => c.Item)];

    private IQueryable<Content> ContentsQuery(System.Linq.Expressions.Expression<Func<Item, bool>> which) =>
         from i in db.Items.AsNoTracking().Where(which)
         join m0 in db.Models on i.ModelId equals m0.Id into mj
         from m in mj.DefaultIfEmpty()
         join k0 in db.Makes on m.MakeId equals k0.Id into kj
         from k in kj.DefaultIfEmpty()
         select new Content(i.CabinetId!.Value, new ElevationItemDto(i.Id, i.Name, i.ItemClass, i.Status, k.Name, m.Name, m.Mounting ?? "rackable", i.UPosition,
             m.RuHeight == null || m.RuHeight < 1 ? 1 : m.RuHeight.Value, i.Face, i.Rails, i.ZeroUSide,
             i.BudgetedW ?? m.TypicalW ?? m.NameplateW, m.WeightKg,
             i.ModelId, m.FrontImagePath != null, m.RearImagePath != null, i.DepthMm ?? m.DepthMm, m != null && m.FullDepth));

    private static RackSummaryDto Summarize(Item cabinet, CabinetDetail? details, List<ElevationItemDto> contents, List<ReservationDto> reservations,
        Dcim.Api.Modules.Telemetry.RackLive? live)
    {
        var totalU = details?.TotalU ?? RackRules.DefaultTotalU;
        var used = RackRules.UsedUnits(totalU, contents.Where(c => c.UPosition is not null && c.Mounting is "rackable" or "shelf").Select(c => (c.UPosition!.Value, c.RuHeight)));
        var reserved = new bool[totalU + 1];
        foreach (var r in reservations.Where(r => !r.Expired))
            for (var u = r.UFrom; u <= r.UTo && u <= totalU; u++) if (!used[u]) reserved[u] = true;

        var usedU = used.Count(x => x);
        var reservedU = reserved.Count(x => x);
        int largest = 0, run = 0;
        for (var u = 1; u <= totalU; u++)
        {
            run = used[u] || reserved[u] ? 0 : run + 1;
            largest = Math.Max(largest, run);
        }

        var budgetedW = contents.Where(c => c.Status != ItemStatuses.Archived).Sum(c => c.BudgetedW ?? 0);
        var limitKw = details?.PowerLimitKw;
        var weight = contents.Sum(c => c.WeightKg ?? 0);
        var devices = contents.Count(c => !Passive.Contains(c.ItemClass));
        double? ampsCapacity = limitKw is null ? null : Math.Round(limitKw.Value * 1000 / NominalVoltage, 1);

        return new RackSummaryDto(
            cabinet.Id, cabinet.Name, totalU, usedU, totalU - usedU, reservedU, largest, Math.Round(100.0 * usedU / totalU, 1),
            contents.Count, devices,
            Math.Round(budgetedW, 1), limitKw, limitKw is > 0 ? Math.Round(budgetedW / (limitKw.Value * 10), 1) : null, live?.MeasuredKw,
            Math.Round(weight, 1), details?.MaxWeightKg,
            ampsCapacity, Math.Round(budgetedW / NominalVoltage, 1), live?.MeasuredAmps,
            limitKw is null ? null : Math.Round(limitKw.Value * 1000 * BtuPerWatt), Math.Round(budgetedW * BtuPerWatt),
            live?.MeasuredKw is { } kw ? Math.Round(kw * 1000 * BtuPerWatt) : null)
        {
            MaxInletC = live?.MaxInletC,
        };
    }
}

public sealed class ReservationWriteValidator : AbstractValidator<ReservationWriteDto>
{
    public ReservationWriteValidator()
    {
        RuleFor(x => x.UFrom).GreaterThanOrEqualTo(1);
        RuleFor(x => x.UTo).GreaterThanOrEqualTo(x => x.UFrom).WithMessage("The last U must not be below the first U.");
        RuleFor(x => x.Face).Must(f => f is "front" or "back").WithMessage("Face must be front or back.");
        RuleFor(x => x.ExpiresAt).Must(d => d is null || d.Value.ToUniversalTime() > DateTime.UtcNow).WithMessage("The last day must not be in the past.");
    }
}
