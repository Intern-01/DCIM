namespace Dcim.Api.Modules.Alarms;

public static class AlarmConditions
{
    public const string Above = "above", Below = "below", EqualTo = "equals", NotEqualTo = "not_equals";
    public static readonly string[] All = [Above, Below, EqualTo, NotEqualTo];

    /// <summary>True when the value breaks the rule. Enum values compare as whole numbers.</summary>
    public static bool Breaks(string condition, double value, double threshold) => condition switch
    {
        Above => value > threshold,
        Below => value < threshold,
        EqualTo => Math.Round(value) == Math.Round(threshold),
        NotEqualTo => Math.Round(value) != Math.Round(threshold),
        _ => false,
    };
}

public static class AlarmSeverities
{
    public const string Critical = "critical", Warning = "warning";
    public static readonly string[] All = [Critical, Warning];
    public static int Rank(string s) => s == Critical ? 2 : 1;
}

/// <summary>An alarm with the item, location and point it belongs to.</summary>
public record AlarmDto(
    long Id, string Kind, string Severity, string State, string Message, double? Value, string? Unit,
    long? RuleId, long? PointId, string? PointName, long? DeviceId, long? ItemId, string? ItemName, string? ItemClass,
    long? LocationId, string? LocationPath,
    DateTime RaisedAt, DateTime? AcknowledgedAt, string? AcknowledgedBy, DateTime? ClearedAt, string? Comment);

public record AlarmPageDto(IReadOnlyList<AlarmDto> Rows, int Total, int Page, int PageSize);

public record AlarmCountDto(int Active, int Critical, int Warning, int Unacknowledged);

public record AckDto(string? Comment);

public record CommentDto(string? Comment);

public record AlarmRuleDto(
    long Id, long PointId, string PointName, string? Unit, string? Role, long ItemId, string ItemName, string ItemClass, string? LocationPath,
    string Condition, double Threshold, string? ThresholdText, int DelayS, string Severity, string? Message, bool Enabled,
    double? LastValue, bool Active);

public record AlarmRuleWriteDto(long PointId, string Condition, double Threshold, int DelayS, string Severity, string? Message, bool Enabled);

/// <summary>The same change on many rules; a field that is null stays as it is, an empty message is removed.</summary>
public record AlarmRuleBulkDto(List<long> Ids, string? Condition = null, double? Threshold = null, int? DelayS = null, string? Severity = null,
    string? Message = null, bool? Enabled = null);

public record AlarmRuleIdsDto(List<long> Ids);

/// <summary>Rules that were really changed or deleted.</summary>
public record AlarmRuleBulkResultDto(int Changed);

public record DefaultRulesResultDto(int Created, int PointsWithRules);

public record RecipientDto(long Id, long? LocationId, string? LocationPath, string Name, string? Email, string? Mobile,
    string MinSeverity, bool EmailEnabled, bool SmsEnabled);

public record RecipientWriteDto(long? LocationId, string Name, string? Email, string? Mobile, string MinSeverity, bool EmailEnabled, bool SmsEnabled);

public record NotificationTestDto(string? Email, string? Mobile);

public record ChannelResultDto(string Channel, string To, bool Ok, string Response);

public record NotificationTestResultDto(IReadOnlyList<ChannelResultDto> Results);
