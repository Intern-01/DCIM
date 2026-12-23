using Dcim.Api.Database.Entities;
using Dcim.Api.Modules.Telemetry;

namespace Dcim.Api.Modules.Alarms;

/// <summary>
/// The rules apply-template (and Settings › Alarm rules › Create default rules) gives a point (plan 14.1):
/// the template's low / high limits, plus fixed rules by role:
/// temperature above the limit (27 °C) warning and 5 °C higher critical; UPS on battery critical;
/// a sensor at the back of a rack reads the air the servers blow out, and one in a fenced yard the open air: their limits are
/// 40 and 45 °C, and the humidity outdoors has none;
/// generator mode not Auto warning. Generator and UPS fault points come from their template (alarm &gt; 0.5 critical).
/// </summary>
public static class DefaultRules
{
    public const int DelayS = 60;
    public const double TemperatureWarnC = 27, TemperatureCritStepC = 5;
    public const double WarmPlaceWarnC = 40;
    public const int UpsOnBattery = 2, GeneratorAuto = 2;

    public static List<AlarmRule> For(Point point, ModelPointTemplate? template, SensorPlace place = SensorPlace.Room)
    {
        var rules = new List<AlarmRule>();
        void Add(string condition, double threshold, string severity, string? message = null) =>
            rules.Add(new AlarmRule { PointId = point.Id, Condition = condition, Threshold = threshold, Severity = severity, DelayS = DelayS, Message = message, Enabled = true });

        switch (point.Role)
        {
            case "temperature":
                var warn = place != SensorPlace.Room ? WarmPlaceWarnC : template?.DefaultHigh ?? TemperatureWarnC;
                Add(AlarmConditions.Above, warn, AlarmSeverities.Warning);
                Add(AlarmConditions.Above, warn + TemperatureCritStepC, AlarmSeverities.Critical);
                if (template?.DefaultLow is { } lowT) Add(AlarmConditions.Below, lowT, template.DefaultSeverity ?? AlarmSeverities.Warning);
                return rules;
            case "humidity" when place == SensorPlace.Outdoors:
                return rules;
            case "ups_mode":
                Add(AlarmConditions.EqualTo, UpsOnBattery, AlarmSeverities.Critical, "On battery");
                return rules;
            case "gen_mode":
                Add(AlarmConditions.NotEqualTo, GeneratorAuto, AlarmSeverities.Warning, "Not in Auto");
                return rules;
        }

        if (template is null) return rules;
        var severity = template.DefaultSeverity ?? AlarmSeverities.Warning;
        var isAlarmFlag = point.Role.EndsWith("_alarm", StringComparison.Ordinal);
        if (template.DefaultHigh is { } high) Add(AlarmConditions.Above, high, severity, isAlarmFlag ? "Alarm" : null);
        if (template.DefaultLow is { } low) Add(AlarmConditions.Below, low, severity);
        return rules;
    }
}
