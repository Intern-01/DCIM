using System.Globalization;
using System.Text;
using Dcim.Api.Common;
using Dcim.Api.Common.Errors;
using Dcim.Api.Common.Security;
using Dcim.Api.Database;
using Dcim.Api.Database.Entities;
using Dcim.Api.Modules.Collection;
using Dcim.Api.Modules.Telemetry;
using FluentValidation;
using Microsoft.EntityFrameworkCore;

namespace Dcim.Api.Modules.Alarms;

public record AlarmFilter(long? LocationId, DateTime? From, DateTime? To, string? Severity, string? Kind, string? State, string? Search);

/// <summary>Alarm lists, acknowledge and comment, alarm rules, notification recipients, alarm CSV (plan 14.2–14.4).</summary>
public sealed class AlarmService(
    DcimDbContext db, ICurrentUser user, AlarmEngine engine, TimeProvider clock,
    IValidator<AlarmRuleWriteDto> ruleValidator, IValidator<AlarmRuleBulkDto> bulkValidator, IValidator<AlarmRuleIdsDto> idsValidator,
    IValidator<RecipientWriteDto> recipientValidator, LocationScope scope)
{
    public const int MaxPageSize = 500;

    private sealed class Row
    {
        public required Alarm A { get; init; }
        public string? PointName { get; init; }
        public string? Unit { get; init; }
        public long? DeviceId { get; init; }
        public long? ItemId { get; init; }
        public string? ItemName { get; init; }
        public string? ItemClass { get; init; }
        public long? LocationId { get; init; }
    }

    private IQueryable<Row> Rows() =>
        from a in db.Alarms.AsNoTracking()
        join p0 in db.Points on a.PointId equals p0.Id into pj
        from p in pj.DefaultIfEmpty()
        join d0 in db.DeviceConnections on a.DeviceConnectionId equals d0.Id into dj
        from d in dj.DefaultIfEmpty()
        join i0 in db.Items on (p != null ? p.ItemId : d.ItemId) equals i0.Id into ij
        from i in ij.DefaultIfEmpty()
        select new Row
        {
            A = a, PointName = p.Name, Unit = p.Unit, DeviceId = a.DeviceConnectionId ?? p.DeviceConnectionId,
            ItemId = i.Id, ItemName = i.Name, ItemClass = i.ItemClass, LocationId = i.LocationId,
        };

    private static AlarmDto ToDto(Row r, LocationIndex index) => new(
        r.A.Id, r.A.Kind, r.A.Severity, r.A.State, r.A.Message, r.A.Value, r.Unit, r.A.RuleId, r.A.PointId, r.PointName, r.DeviceId,
        r.ItemId, r.ItemName, r.ItemClass, r.LocationId, r.LocationId is { } l ? index.Path(l) : null,
        r.A.RaisedAt, r.A.AcknowledgedAt, r.A.AcknowledgedBy, r.A.ClearedAt, r.A.Comment);

    private async Task<(IQueryable<Row> Query, LocationIndex Index)> FilteredAsync(AlarmFilter f, CancellationToken ct)
    {
        var index = await LocationIndex.LoadAsync(db, ct);
        var q = Rows();
        var allowed = await scope.AllowedAsync(ct);
        if (f.LocationId is { } loc)
        {
            if (!index.Exists(loc) || (allowed is not null && !allowed.Contains(loc))) throw ApiException.NotFound("Location", loc);
            var locs = index.SelfAndDescendants(loc);
            if (allowed is not null) locs.IntersectWith(allowed);
            q = q.Where(r => r.LocationId != null && locs.Contains(r.LocationId.Value));
        }
        else if (allowed is not null)
        {
            var locs = allowed.ToList();
            q = q.Where(r => r.LocationId != null && locs.Contains(r.LocationId.Value));
        }
        if (f.From is { } from) { var u = from.ToUniversalTime(); q = q.Where(r => r.A.RaisedAt >= u); }
        if (f.To is { } to) { var u = to.ToUniversalTime(); q = q.Where(r => r.A.RaisedAt < u); }
        if (!string.IsNullOrWhiteSpace(f.Severity))
        {
            if (!AlarmSeverities.All.Contains(f.Severity)) throw ApiException.Invalid("severity", "Severity must be critical or warning.");
            q = q.Where(r => r.A.Severity == f.Severity);
        }
        if (!string.IsNullOrWhiteSpace(f.Kind))
        {
            if (f.Kind is not ("threshold" or "comm_loss")) throw ApiException.Invalid("kind", "Kind must be threshold or comm_loss.");
            q = q.Where(r => r.A.Kind == f.Kind);
        }
        switch (f.State)
        {
            case null or "": break;
            case "active": q = q.Where(r => r.A.State == "active"); break;
            case "cleared": q = q.Where(r => r.A.State == "cleared"); break;
            case "unacknowledged": q = q.Where(r => r.A.AcknowledgedAt == null); break;
            default: throw ApiException.Invalid("state", "State must be active, cleared or unacknowledged.");
        }
        if (!string.IsNullOrWhiteSpace(f.Search))
        {
            var s = $"%{f.Search.Trim()}%";
            q = q.Where(r => EF.Functions.ILike(r.A.Message, s) || (r.ItemName != null && EF.Functions.ILike(r.ItemName, s)));
        }
        return (q, index);
    }

    public async Task<List<AlarmDto>> ActiveAsync(long? locationId, CancellationToken ct)
    {
        var (q, index) = await FilteredAsync(new AlarmFilter(locationId, null, null, null, null, "active", null), ct);
        var rows = await q.ToListAsync(ct);
        return [.. rows.OrderByDescending(r => r.A.Severity == AlarmSeverities.Critical).ThenByDescending(r => r.A.RaisedAt).Select(r => ToDto(r, index))];
    }

    public async Task<AlarmPageDto> HistoryAsync(AlarmFilter f, int page, int pageSize, CancellationToken ct)
    {
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, MaxPageSize);
        var (q, index) = await FilteredAsync(f, ct);
        var total = await q.CountAsync(ct);
        var rows = await q.OrderByDescending(r => r.A.RaisedAt).ThenByDescending(r => r.A.Id).Skip((page - 1) * pageSize).Take(pageSize).ToListAsync(ct);
        return new AlarmPageDto([.. rows.Select(r => ToDto(r, index))], total, page, pageSize);
    }

    public async Task<AlarmCountDto> CountsAsync(long? locationId, CancellationToken ct)
    {
        var (q, _) = await FilteredAsync(new AlarmFilter(locationId, null, null, null, null, "active", null), ct);
        var rows = await q.Select(r => new { r.A.Severity, Ack = r.A.AcknowledgedAt != null }).ToListAsync(ct);
        return new AlarmCountDto(rows.Count, rows.Count(r => r.Severity == AlarmSeverities.Critical), rows.Count(r => r.Severity == AlarmSeverities.Warning), rows.Count(r => !r.Ack));
    }

    public async Task<AlarmDto> GetAsync(long id, CancellationToken ct)
    {
        var index = await LocationIndex.LoadAsync(db, ct);
        var row = await Rows().FirstOrDefaultAsync(r => r.A.Id == id, ct) ?? throw ApiException.NotFound("Alarm", id);
        return ToDto(row, index);
    }

    private static string? Clean(string? comment) =>
        string.IsNullOrWhiteSpace(comment) ? null : comment.Trim().Length > 2000 ? throw ApiException.Invalid("comment", "At most 2000 characters.") : comment.Trim();

    /// <summary>Records who acknowledged and when (the user is "system" until phase 15), with an optional comment.</summary>
    public async Task<AlarmDto> AckAsync(long id, string? comment, CancellationToken ct)
    {
        var alarm = await db.Alarms.FirstOrDefaultAsync(a => a.Id == id, ct) ?? throw ApiException.NotFound("Alarm", id);
        if (alarm.AcknowledgedAt is not null) throw ApiException.Conflict($"Alarm {id} was acknowledged by {alarm.AcknowledgedBy} at {alarm.AcknowledgedAt:yyyy-MM-dd HH:mm:ss} UTC.");
        alarm.AcknowledgedAt = clock.GetUtcNow().UtcDateTime;
        alarm.AcknowledgedBy = user.Username;
        if (Clean(comment) is { } c) alarm.Comment = c;
        await db.SaveChangesAsync(ct);
        return await GetAsync(id, ct);
    }

    public async Task<AlarmDto> CommentAsync(long id, string? comment, CancellationToken ct)
    {
        var alarm = await db.Alarms.FirstOrDefaultAsync(a => a.Id == id, ct) ?? throw ApiException.NotFound("Alarm", id);
        alarm.Comment = Clean(comment);
        await db.SaveChangesAsync(ct);
        return await GetAsync(id, ct);
    }

    /// <summary>Alarm history as CSV (UTC times), written straight to the response.</summary>
    public async Task ExportCsvAsync(AlarmFilter f, Stream output, CancellationToken ct)
    {
        var (q, index) = await FilteredAsync(f, ct);
        await using var w = new StreamWriter(output, new UTF8Encoding(true), 64 * 1024, leaveOpen: true);
        await w.WriteLineAsync("Id,Raised (UTC),Cleared (UTC),Severity,Kind,State,Item,Location,Point,Value,Unit,Message,Acknowledged (UTC),Acknowledged by,Comment");
        static string Csv(string? s) => s is null ? "" : s.IndexOfAny([',', '"', '\n', '\r']) >= 0 ? $"\"{s.Replace("\"", "\"\"")}\"" : s;
        static string T(DateTime? d) => d?.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture) ?? "";
        await foreach (var r in q.OrderByDescending(r => r.A.RaisedAt).ThenByDescending(r => r.A.Id).AsAsyncEnumerable().WithCancellation(ct))
        {
            var d = ToDto(r, index);
            await w.WriteLineAsync(string.Join(',', d.Id.ToString(CultureInfo.InvariantCulture), T(d.RaisedAt), T(d.ClearedAt), d.Severity, d.Kind, d.State,
                Csv(d.ItemName), Csv(d.LocationPath), Csv(d.PointName), d.Value?.ToString("0.####", CultureInfo.InvariantCulture) ?? "", Csv(d.Unit),
                Csv(d.Message), T(d.AcknowledgedAt), Csv(d.AcknowledgedBy), Csv(d.Comment)));
        }
    }

    // ---------------------------------------------------------------- rules
    public Task<List<AlarmRuleDto>> RulesAsync(long? locationId, long? itemId, CancellationToken ct) => RulesAsync(locationId, itemId, null, ct);

    private async Task<List<AlarmRuleDto>> RulesAsync(long? locationId, long? itemId, long? ruleId, CancellationToken ct)
    {
        var index = await LocationIndex.LoadAsync(db, ct);
        var q = from r in db.AlarmRules.AsNoTracking()
                join p in db.Points on r.PointId equals p.Id
                join i in db.Items on p.ItemId equals i.Id
                select new { R = r, P = p, I = i };
        if (locationId is { } loc)
        {
            if (!index.Exists(loc)) throw ApiException.NotFound("Location", loc);
            var locs = index.SelfAndDescendants(loc);
            q = q.Where(x => locs.Contains(x.I.LocationId));
        }
        if (itemId is { } item) q = q.Where(x => x.I.Id == item);
        if (ruleId is { } only) q = q.Where(x => x.R.Id == only);
        var rows = await q.ToListAsync(ct);
        var ids = rows.Select(x => x.R.Id).ToList();
        var active = (await db.Alarms.AsNoTracking().Where(a => a.State == "active" && a.RuleId != null && ids.Contains(a.RuleId.Value)).Select(a => a.RuleId!.Value).ToListAsync(ct)).ToHashSet();
        return [.. rows.OrderBy(x => x.I.Name, StringComparer.OrdinalIgnoreCase).ThenBy(x => x.P.Name).ThenBy(x => x.R.Threshold)
            .Select(x => new AlarmRuleDto(x.R.Id, x.P.Id, x.P.Name, x.P.Unit, x.P.Role, x.I.Id, x.I.Name, x.I.ItemClass, index.Path(x.I.LocationId),
                x.R.Condition, x.R.Threshold, EnumLabels.For(x.P.Role, x.R.Threshold), x.R.DelayS, x.R.Severity, x.R.Message, x.R.Enabled,
                x.P.LastValue, active.Contains(x.R.Id)))];
    }

    private async Task<AlarmRuleDto> RuleAsync(long id, CancellationToken ct) =>
        (await RulesAsync(null, null, id, ct)).FirstOrDefault() ?? throw ApiException.NotFound("Alarm rule", id);

    private static void Apply(AlarmRule r, AlarmRuleWriteDto dto)
    {
        r.PointId = dto.PointId;
        r.Condition = dto.Condition;
        r.Threshold = dto.Threshold;
        r.DelayS = dto.DelayS;
        r.Severity = dto.Severity;
        r.Message = string.IsNullOrWhiteSpace(dto.Message) ? null : dto.Message.Trim();
        r.Enabled = dto.Enabled;
    }

    public async Task<AlarmRuleDto> CreateRuleAsync(AlarmRuleWriteDto dto, CancellationToken ct)
    {
        await ruleValidator.EnsureValidAsync(dto, ct);
        if (!await db.Points.AnyAsync(p => p.Id == dto.PointId, ct)) throw ApiException.Invalid("pointId", $"Point {dto.PointId} does not exist.");
        var rule = new AlarmRule();
        Apply(rule, dto);
        db.AlarmRules.Add(rule);
        await db.SaveChangesAsync(ct);
        return await RuleAsync(rule.Id, ct);
    }

    /// <summary>Changing or disabling a rule clears its active alarm; the evaluator raises it again if the new rule is still broken.</summary>
    public async Task<AlarmRuleDto> UpdateRuleAsync(long id, AlarmRuleWriteDto dto, CancellationToken ct)
    {
        await ruleValidator.EnsureValidAsync(dto, ct);
        var rule = await db.AlarmRules.FirstOrDefaultAsync(r => r.Id == id, ct) ?? throw ApiException.NotFound("Alarm rule", id);
        if (dto.PointId != rule.PointId && !await db.Points.AnyAsync(p => p.Id == dto.PointId, ct))
            throw ApiException.Invalid("pointId", $"Point {dto.PointId} does not exist.");
        Apply(rule, dto);
        await ClearRuleAlarmsAsync([id], ct);
        await db.SaveChangesAsync(ct);
        engine.Forget(id);
        return await RuleAsync(id, ct);
    }

    public async Task DeleteRuleAsync(long id, CancellationToken ct)
    {
        var rule = await db.AlarmRules.FirstOrDefaultAsync(r => r.Id == id, ct) ?? throw ApiException.NotFound("Alarm rule", id);
        await ClearRuleAlarmsAsync([id], ct);
        db.AlarmRules.Remove(rule);
        await db.SaveChangesAsync(ct);
        engine.Forget(id);
    }

    /// <summary>The same change on many rules, all or nothing. A condition and a threshold only mean something on rules of one reading.</summary>
    public async Task<AlarmRuleBulkResultDto> BulkChangeRulesAsync(AlarmRuleBulkDto dto, CancellationToken ct)
    {
        await bulkValidator.EnsureValidAsync(dto, ct);
        var ids = dto.Ids.Distinct().ToList();
        var rules = await db.AlarmRules.Where(r => ids.Contains(r.Id)).ToListAsync(ct);
        if (rules.Count < ids.Count) throw ApiException.Invalid("ids", $"{ids.Count - rules.Count} of the rules no longer exist.");
        if (dto.Condition is not null || dto.Threshold is not null)
        {
            var pointIds = rules.Select(r => r.PointId).Distinct().ToList();
            var readings = await db.Points.Where(p => pointIds.Contains(p.Id)).Select(p => new { p.Role, p.Name, p.Unit }).Distinct().CountAsync(ct);
            if (readings > 1) throw ApiException.Invalid(dto.Threshold is not null ? "threshold" : "condition", "The rules are for different readings.");
        }
        foreach (var r in rules)
        {
            if (dto.Condition is not null) r.Condition = dto.Condition;
            if (dto.Threshold is { } threshold) r.Threshold = threshold;
            if (dto.DelayS is { } delay) r.DelayS = delay;
            if (dto.Severity is not null) r.Severity = dto.Severity;
            if (dto.Message is not null) r.Message = string.IsNullOrWhiteSpace(dto.Message) ? null : dto.Message.Trim();
            if (dto.Enabled is { } enabled) r.Enabled = enabled;
        }
        // the alarm of a rule that stays as it was is not touched
        var changed = db.ChangeTracker.Entries<AlarmRule>().Where(e => e.State == EntityState.Modified).Select(e => e.Entity.Id).ToList();
        await ClearRuleAlarmsAsync(changed, ct);
        await db.SaveChangesAsync(ct);
        changed.ForEach(engine.Forget);
        return new AlarmRuleBulkResultDto(changed.Count);
    }

    /// <summary>Deletes many rules and clears their alarms; one that is gone already is no failure.</summary>
    public async Task<AlarmRuleBulkResultDto> BulkDeleteRulesAsync(AlarmRuleIdsDto dto, CancellationToken ct)
    {
        await idsValidator.EnsureValidAsync(dto, ct);
        var rules = await db.AlarmRules.Where(r => dto.Ids.Contains(r.Id)).ToListAsync(ct);
        var ids = rules.Select(r => r.Id).ToList();
        await ClearRuleAlarmsAsync(ids, ct);
        db.AlarmRules.RemoveRange(rules);
        await db.SaveChangesAsync(ct);
        ids.ForEach(engine.Forget);
        return new AlarmRuleBulkResultDto(ids.Count);
    }

    private async Task ClearRuleAlarmsAsync(IReadOnlyCollection<long> ruleIds, CancellationToken ct)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        foreach (var a in await db.Alarms.Where(a => a.RuleId != null && ruleIds.Contains(a.RuleId.Value) && a.State == "active").ToListAsync(ct))
        {
            a.State = "cleared";
            a.ClearedAt = now;
        }
    }

    /// <summary>Default rules (see <see cref="DefaultRules"/>) for every point that has none yet; with a device id, only its points.</summary>
    public async Task<DefaultRulesResultDto> CreateDefaultRulesAsync(long? deviceId, CancellationToken ct)
    {
        var points = await db.Points.AsNoTracking()
            .Where(p => deviceId == null || p.DeviceConnectionId == deviceId)
            .Where(p => !db.AlarmRules.Any(r => r.PointId == p.Id)).ToListAsync(ct);
        var created = await AddDefaultRulesAsync(points, ct);
        await db.SaveChangesAsync(ct);
        var withRules = await db.AlarmRules.Select(r => r.PointId).Distinct().CountAsync(ct);
        return new DefaultRulesResultDto(created, withRules);
    }

    /// <summary>Adds the default rules of these points to the context (not saved). Templates are matched on the item's model by role and name.</summary>
    public async Task<int> AddDefaultRulesAsync(IReadOnlyList<Point> points, CancellationToken ct)
    {
        if (points.Count == 0) return 0;
        var itemIds = points.Select(p => p.ItemId).Distinct().ToList();
        var models = await db.Items.AsNoTracking().Where(i => itemIds.Contains(i.Id) && i.ModelId != null).ToDictionaryAsync(i => i.Id, i => i.ModelId!.Value, ct);
        var rear = (await SensorPlaces.RearIds(db).Where(id => itemIds.Contains(id)).ToListAsync(ct)).ToHashSet();
        var outdoors = (await SensorPlaces.OutdoorIds(db).Where(id => itemIds.Contains(id)).ToListAsync(ct)).ToHashSet();
        var modelIds = models.Values.Distinct().ToList();
        var templates = (await db.ModelPointTemplates.AsNoTracking().Where(t => modelIds.Contains(t.ModelId)).ToListAsync(ct)).ToLookup(t => t.ModelId);
        var count = 0;
        foreach (var p in points)
        {
            var mine = models.TryGetValue(p.ItemId, out var m) ? templates[m].ToList() : [];
            var template = mine.FirstOrDefault(t => t.Role == p.Role && string.Equals(t.Name, p.Name, StringComparison.OrdinalIgnoreCase))
                ?? mine.FirstOrDefault(t => t.Role == p.Role && p.Role != "other");
            var rules = DefaultRules.For(p, template,
                rear.Contains(p.ItemId) ? SensorPlace.RackRear : outdoors.Contains(p.ItemId) ? SensorPlace.Outdoors : SensorPlace.Room);
            db.AlarmRules.AddRange(rules);
            count += rules.Count;
        }
        return count;
    }

    // ---------------------------------------------------------------- recipients
    public async Task<List<RecipientDto>> RecipientsAsync(CancellationToken ct)
    {
        var index = await LocationIndex.LoadAsync(db, ct);
        var rows = await db.NotificationRecipients.AsNoTracking().ToListAsync(ct);
        return [.. rows.OrderBy(r => r.Name, StringComparer.OrdinalIgnoreCase).Select(r => ToDto(r, index))];
    }

    private static RecipientDto ToDto(NotificationRecipient r, LocationIndex index) =>
        new(r.Id, r.LocationId, r.LocationId is { } l ? index.Path(l) : null, r.Name, r.Email, r.Mobile, r.MinSeverity, r.EmailEnabled, r.SmsEnabled);

    private async Task ApplyAsync(NotificationRecipient r, RecipientWriteDto dto, CancellationToken ct)
    {
        await recipientValidator.EnsureValidAsync(dto, ct);
        if (dto.LocationId is { } loc && !await db.Locations.AnyAsync(l => l.Id == loc, ct)) throw ApiException.Invalid("locationId", $"Location {loc} does not exist.");
        r.LocationId = dto.LocationId;
        r.Name = dto.Name.Trim();
        r.Email = string.IsNullOrWhiteSpace(dto.Email) ? null : dto.Email.Trim();
        r.Mobile = string.IsNullOrWhiteSpace(dto.Mobile) ? null : dto.Mobile.Trim();
        r.MinSeverity = dto.MinSeverity;
        r.EmailEnabled = dto.EmailEnabled;
        r.SmsEnabled = dto.SmsEnabled;
    }

    public async Task<RecipientDto> CreateRecipientAsync(RecipientWriteDto dto, CancellationToken ct)
    {
        var r = new NotificationRecipient();
        await ApplyAsync(r, dto, ct);
        db.NotificationRecipients.Add(r);
        await db.SaveChangesAsync(ct);
        return ToDto(r, await LocationIndex.LoadAsync(db, ct));
    }

    public async Task<RecipientDto> UpdateRecipientAsync(long id, RecipientWriteDto dto, CancellationToken ct)
    {
        var r = await db.NotificationRecipients.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw ApiException.NotFound("Recipient", id);
        await ApplyAsync(r, dto, ct);
        await db.SaveChangesAsync(ct);
        return ToDto(r, await LocationIndex.LoadAsync(db, ct));
    }

    public async Task DeleteRecipientAsync(long id, CancellationToken ct)
    {
        var r = await db.NotificationRecipients.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw ApiException.NotFound("Recipient", id);
        db.NotificationRecipients.Remove(r);
        await db.SaveChangesAsync(ct);
    }
}

public sealed class AlarmRuleWriteValidator : AbstractValidator<AlarmRuleWriteDto>
{
    public AlarmRuleWriteValidator()
    {
        RuleFor(x => x.PointId).GreaterThan(0).WithMessage("Choose a point.");
        RuleFor(x => x.Condition).Must(c => AlarmConditions.All.Contains(c)).WithMessage("Condition must be above, below, equals or not_equals.");
        RuleFor(x => x.Threshold).Must(double.IsFinite).WithMessage("Threshold must be a number.");
        RuleFor(x => x.DelayS).InclusiveBetween(0, 86_400).WithMessage("Delay must be 0–86400 s.");
        RuleFor(x => x.Severity).Must(s => AlarmSeverities.All.Contains(s)).WithMessage("Severity must be critical or warning.");
        RuleFor(x => x.Message).MaximumLength(200);
    }
}

public sealed class AlarmRuleBulkValidator : AbstractValidator<AlarmRuleBulkDto>
{
    public AlarmRuleBulkValidator()
    {
        RuleFor(x => x.Ids).Must(AlarmRuleIdsValidator.Fits).WithMessage(AlarmRuleIdsValidator.Text);
        RuleFor(x => x.Condition).Must(c => c is null || AlarmConditions.All.Contains(c)).WithMessage("Condition must be above, below, equals or not_equals.");
        RuleFor(x => x.Threshold).Must(t => t is null || double.IsFinite(t.Value)).WithMessage("Threshold must be a number.");
        RuleFor(x => x.DelayS).InclusiveBetween(0, 86_400).WithMessage("Delay must be 0–86400 s.");
        RuleFor(x => x.Severity).Must(s => s is null || AlarmSeverities.All.Contains(s)).WithMessage("Severity must be critical or warning.");
        RuleFor(x => x.Message).MaximumLength(200);
        RuleFor(x => x).Must(x => x.Condition != null || x.Threshold != null || x.DelayS != null || x.Severity != null || x.Message != null || x.Enabled != null)
            .WithMessage("Nothing to change.");
    }
}

public sealed class AlarmRuleIdsValidator : AbstractValidator<AlarmRuleIdsDto>
{
    public const int Most = 20_000;
    public const string Text = "Between 1 and 20000 rules at a time.";
    public static bool Fits(List<long>? ids) => ids is { Count: > 0 and <= Most };
    public AlarmRuleIdsValidator() => RuleFor(x => x.Ids).Must(Fits).WithMessage(Text);
}

public sealed class RecipientWriteValidator : AbstractValidator<RecipientWriteDto>
{
    public RecipientWriteValidator()
    {
        RuleFor(x => x.Name).NotEmpty().MaximumLength(100);
        RuleFor(x => x.Email).EmailAddress().When(x => !string.IsNullOrWhiteSpace(x.Email)).WithMessage("Not an email address.");
        RuleFor(x => x.Email).NotEmpty().When(x => x.EmailEnabled).WithMessage("Give an email address, or turn email off.");
        RuleFor(x => x.Mobile).Matches(@"^\+?[0-9 ()-]{6,20}$").When(x => !string.IsNullOrWhiteSpace(x.Mobile)).WithMessage("Mobile: digits, spaces, + ( ) - only.");
        RuleFor(x => x.Mobile).NotEmpty().When(x => x.SmsEnabled).WithMessage("Give a mobile number, or turn SMS off.");
        RuleFor(x => x.MinSeverity).Must(s => AlarmSeverities.All.Contains(s)).WithMessage("Minimum severity must be critical or warning.");
    }
}
