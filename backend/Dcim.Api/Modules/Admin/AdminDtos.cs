namespace Dcim.Api.Modules.Admin;

public record PicklistDto(long Id, string ListType, string Value, int SortOrder);
public record PicklistWriteDto(string ListType, string Value, int? SortOrder = null);

/// <summary>An admin-defined item field. <c>UsedBy</c> = items that hold a value for it.</summary>
public record CustomFieldDto(
    long Id, string Label, string FieldType, string[] Options, string[] ItemClasses, bool IsRequired, bool IsUnique,
    int DisplayOrder, int UsedBy);

public record CustomFieldWriteDto(
    string Label, string FieldType, string[]? Options = null, string[]? ItemClasses = null, bool IsRequired = false,
    bool IsUnique = false, int DisplayOrder = 0);

public record RequirableFieldDto(string Name, string Label);

/// <summary>Built-in item fields an admin can make mandatory, and the ones chosen per item class.</summary>
public record RequiredFieldsDto(List<RequirableFieldDto> Fields, Dictionary<string, List<string>> ByClass);

/// <summary>
/// One system setting. Secrets (<c>Kind</c> = secret) never return a value: <c>IsSet</c> tells whether one is stored.
/// </summary>
public record SettingDto(
    string Key, string Group, string Kind, string? Value, bool IsSet, string? Default, double? Min, double? Max, string[]? Choices);

public record AuditEntryDto(
    long Id, DateTime Ts, string Username, string EntityType, string? EntityId, string Action, string? Field,
    string? OldValue, string? NewValue, string? Ip);

public record AuditFacetsDto(List<string> EntityTypes, List<string> Users);

public record LimitsDto(double Warn, double Crit);

/// <summary>Limits used to colour racks: ok below warn, warning from warn, critical from crit.</summary>
public record DisplaySettingsDto(LimitsDto InletTempC, LimitsDto PowerPct, LimitsDto UUsedPct);
