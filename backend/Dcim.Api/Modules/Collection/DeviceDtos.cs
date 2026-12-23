namespace Dcim.Api.Modules.Collection;

/// <summary>A device connection. Secrets are never returned, only whether one is set.</summary>
public record DeviceDto(
    long Id, long ItemId, string ItemName, string ItemClass, string Protocol, string Host, int Port,
    string? SnmpVersion, bool HasCommunity, string? V3User, string? V3AuthProto, bool HasV3AuthSecret, string? V3PrivProto, bool HasV3PrivSecret,
    int? ModbusUnitId, int? BacnetDeviceInstance, int PollIntervalS, int TimeoutMs, int Retries, bool Enabled,
    string CommStatus, DateTime? LastSuccessAt, string? LastError, int PointCount);

/// <summary>
/// Create or update a device. Secrets: null keeps the stored value, "" clears it, anything else replaces it.
/// </summary>
public record DeviceWriteDto(
    long ItemId, string Protocol, string Host, int Port,
    string? SnmpVersion = null, string? Community = null,
    string? V3User = null, string? V3AuthProto = null, string? V3AuthSecret = null, string? V3PrivProto = null, string? V3PrivSecret = null,
    int? ModbusUnitId = null, int? BacnetDeviceInstance = null,
    int PollIntervalS = 30, int TimeoutMs = 3000, int Retries = 1, bool Enabled = true);

public record PointDto(
    long Id, long DeviceConnectionId, long ItemId, string ItemName, string Name, string Role, string Address, string DataType,
    double Scale, double Offset, string? Unit, int LogIntervalS, bool Enabled,
    double? LastValue, string? LastText, DateTime? LastTs, string Quality);

public record PointWriteDto(
    long DeviceConnectionId, string Name, string Role, string Address, string DataType,
    double Scale = 1, double Offset = 0, string? Unit = null, int LogIntervalS = 60, bool Enabled = true, long? ItemId = null);

public record DeviceTestPointDto(long PointId, string Name, string Address, double? Value, string? Text, string? Unit, string? Error);

/// <summary>One read of every enabled point; nothing is stored.</summary>
public record DeviceTestDto(bool Reached, string? Error, int DurationMs, IReadOnlyList<DeviceTestPointDto> Points);

/// <summary>What connecting an item gives it: the readings of its model, the protocols their addresses fit, and whether they need the {n} number.</summary>
public record DeviceTemplateDto(IReadOnlyList<string> Protocols, bool NeedsIndex, IReadOnlyList<string> Readings);

public record ApplyTemplateResultDto(int Created, int Skipped, IReadOnlyList<PointDto> Points);

public record DeviceSummaryDto(int Enabled, int Online);
