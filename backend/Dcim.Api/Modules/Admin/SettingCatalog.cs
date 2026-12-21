using System.Globalization;
using System.Net.Mail;

namespace Dcim.Api.Modules.Admin;

/// <summary>A setting the system knows: its group, type, default and limits.</summary>
public sealed record SettingDef(
    string Key, string Group, string Kind, string? Default = null, double? Min = null, double? Max = null, string[]? Choices = null)
{
    public bool IsSecret => Kind == SettingKinds.Secret;

    /// <summary>Checks a non-empty value and returns the text to store, or an error.</summary>
    public (string? Value, string? Error) Normalize(string text)
    {
        switch (Kind)
        {
            case SettingKinds.Int:
                if (!int.TryParse(text, NumberStyles.Integer, CultureInfo.InvariantCulture, out var i)) return (null, "Must be a whole number.");
                return InRange(i) ? (i.ToString(CultureInfo.InvariantCulture), null) : (null, RangeText());
            case SettingKinds.Number:
                if (!double.TryParse(text, NumberStyles.Float, CultureInfo.InvariantCulture, out var d) || !double.IsFinite(d)) return (null, "Must be a number.");
                return InRange(d) ? (d.ToString("0.###", CultureInfo.InvariantCulture), null) : (null, RangeText());
            case SettingKinds.Bool:
                return bool.TryParse(text, out var b) ? (b ? "true" : "false", null) : (null, "Must be true or false.");
            case SettingKinds.Choice:
                return Choices!.Contains(text) ? (text, null) : (null, $"Must be one of: {string.Join(", ", Choices!)}.");
            case SettingKinds.Email:
                return MailAddress.TryCreate(text, out var mail) && mail.Address == text ? (text, null) : (null, "Must be an email address.");
            case SettingKinds.Url:
                return Uri.TryCreate(text, UriKind.Absolute, out var uri) && uri.Scheme is "http" or "https"
                    ? (text, null) : (null, "Must be an http or https address.");
            default:
                return text.Length <= 500 ? (text, null) : (null, "At most 500 characters.");
        }
    }

    private bool InRange(double v) => (Min is null || v >= Min) && (Max is null || v <= Max);
    private string RangeText() => $"Must be between {Min?.ToString(CultureInfo.InvariantCulture)} and {Max?.ToString(CultureInfo.InvariantCulture)}.";
}

public static class SettingKinds
{
    public const string Text = "text", Int = "int", Number = "number", Bool = "bool", Choice = "choice",
        Email = "email", Url = "url", Secret = "secret";
}

/// <summary>Every key the <c>settings</c> table may hold. Unknown keys are refused.</summary>
public static class SettingCatalog
{
    public static readonly IReadOnlyList<SettingDef> All =
    [
        new("retention_raw_days", "retention", SettingKinds.Int, "90", 1, 3650),

        new("threshold_inlet_temp_warn_c", "thresholds", SettingKinds.Number, "25", 0, 60),
        new("threshold_inlet_temp_crit_c", "thresholds", SettingKinds.Number, "27", 0, 60),
        new("threshold_power_pct_warn", "thresholds", SettingKinds.Number, "80", 0, 100),
        new("threshold_power_pct_crit", "thresholds", SettingKinds.Number, "95", 0, 100),
        new("threshold_u_used_pct_warn", "thresholds", SettingKinds.Number, "70", 0, 100),
        new("threshold_u_used_pct_crit", "thresholds", SettingKinds.Number, "90", 0, 100),

        new("email_enabled", "email", SettingKinds.Bool, "false"),
        new("smtp_host", "email", SettingKinds.Text),
        new("smtp_port", "email", SettingKinds.Int, "587", 1, 65535),
        new("smtp_security", "email", SettingKinds.Choice, "starttls", Choices: ["none", "starttls", "ssl"]),
        new("smtp_username", "email", SettingKinds.Text),
        new("smtp_password", "email", SettingKinds.Secret),
        new("smtp_from", "email", SettingKinds.Email),
        new("smtp_from_name", "email", SettingKinds.Text, "DCIM"),

        new("sms_enabled", "sms", SettingKinds.Bool, "false"),
        new("sms_gateway_url", "sms", SettingKinds.Url),
        new("sms_api_key", "sms", SettingKinds.Secret),
        new("sms_sender", "sms", SettingKinds.Text),

        new("session_timeout_min", "security", SettingKinds.Int, "30", 5, 1440),
        new("password_min_length", "security", SettingKinds.Int, "10", 8, 64),
        new("lockout_attempts", "security", SettingKinds.Int, "5", 1, 20),
        new("lockout_minutes", "security", SettingKinds.Int, "15", 1, 1440),
        new("login_banner", "security", SettingKinds.Text, "Authorised users only. All activity is logged."),
    ];

    public static readonly IReadOnlyDictionary<string, SettingDef> ByKey = All.ToDictionary(d => d.Key);

    /// <summary>Warning must stay below critical for each of these pairs.</summary>
    public static readonly (string Warn, string Crit)[] ThresholdPairs =
    [
        ("threshold_inlet_temp_warn_c", "threshold_inlet_temp_crit_c"),
        ("threshold_power_pct_warn", "threshold_power_pct_crit"),
        ("threshold_u_used_pct_warn", "threshold_u_used_pct_crit"),
    ];

    /// <summary>
    /// Secret keys by name, for code that cannot see this module (the audit interceptor masks them).
    /// Every secret in <see cref="All"/> must match; a test checks it.
    /// </summary>
    public static bool LooksSecret(string key) =>
        key.EndsWith("_password", StringComparison.Ordinal) || key.EndsWith("_api_key", StringComparison.Ordinal)
        || key.EndsWith("_secret", StringComparison.Ordinal);
}
