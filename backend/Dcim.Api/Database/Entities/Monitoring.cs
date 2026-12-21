using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace Dcim.Api.Database.Entities;

[Table("device_connections")]
public class DeviceConnection : Entity
{
    public long ItemId { get; set; }
    public string Protocol { get; set; } = "snmp";         // snmp | modbus | bacnet
    public string Host { get; set; } = "";
    public int Port { get; set; }
    public string? SnmpVersion { get; set; }
    public string? Community { get; set; }                 // encrypted
    public string? V3User { get; set; }
    public string? V3AuthProto { get; set; }
    public string? V3AuthSecret { get; set; }              // encrypted
    public string? V3PrivProto { get; set; }
    public string? V3PrivSecret { get; set; }              // encrypted
    public int? ModbusUnitId { get; set; }
    public int? BacnetDeviceInstance { get; set; }
    public int PollIntervalS { get; set; } = 30;
    public int TimeoutMs { get; set; } = 3000;
    public int Retries { get; set; } = 1;
    public bool Enabled { get; set; } = true;
    public string CommStatus { get; set; } = "unknown";    // unknown | online | offline
    public DateTime? LastSuccessAt { get; set; }
    public string? LastError { get; set; }
}

[Table("points")]
public class Point : Entity
{
    public long DeviceConnectionId { get; set; }
    public long ItemId { get; set; }
    public string Name { get; set; } = "";
    public string Role { get; set; } = "other";
    public string Address { get; set; } = "";
    public string DataType { get; set; } = "float32";
    public double Scale { get; set; } = 1;
    public double Offset { get; set; }
    public string? Unit { get; set; }
    public int LogIntervalS { get; set; } = 60;
    public bool Enabled { get; set; } = true;
    public double? LastValue { get; set; }
    public string? LastText { get; set; }
    public DateTime? LastTs { get; set; }
    public string Quality { get; set; } = "stale";         // good | bad | stale
}

[Table("alarm_rules")]
public class AlarmRule : Entity
{
    public long PointId { get; set; }
    public string Condition { get; set; } = "above";       // above | below | equals | not_equals
    public double Threshold { get; set; }
    public int DelayS { get; set; } = 60;
    public string Severity { get; set; } = "warning";      // critical | warning
    public string? Message { get; set; }
    public bool Enabled { get; set; } = true;
}

[Table("alarms")]
public class Alarm : Entity
{
    public long? RuleId { get; set; }
    public long? PointId { get; set; }
    public long? DeviceConnectionId { get; set; }
    public string Kind { get; set; } = "threshold";        // threshold | comm_loss
    public string Severity { get; set; } = "warning";
    public string Message { get; set; } = "";
    public double? Value { get; set; }
    public DateTime RaisedAt { get; set; }
    public DateTime? AcknowledgedAt { get; set; }
    public string? AcknowledgedBy { get; set; }
    public DateTime? ClearedAt { get; set; }
    public string State { get; set; } = "active";         // active | cleared
    public string? Comment { get; set; }
}

[Table("notification_recipients")]
public class NotificationRecipient : Entity
{
    public long? LocationId { get; set; }
    public string Name { get; set; } = "";
    public string? Email { get; set; }
    public string? Mobile { get; set; }
    public string MinSeverity { get; set; } = "critical";
    public bool EmailEnabled { get; set; } = true;
    public bool SmsEnabled { get; set; }
}

[Table("settings")]
public class Setting : ITimestamped
{
    [Key] public string Key { get; set; } = "";
    public string? Value { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }
}

[Table("audit_log")]
public class AuditLog
{
    public long Id { get; set; }
    public DateTime Ts { get; set; }
    public long? UserId { get; set; }
    public string Username { get; set; } = "";
    public string EntityType { get; set; } = "";
    public string? EntityId { get; set; }
    public string Action { get; set; } = "";               // create | update | delete | login
    public string? Field { get; set; }
    public string? OldValue { get; set; }
    public string? NewValue { get; set; }
    public string? Ip { get; set; }
}
