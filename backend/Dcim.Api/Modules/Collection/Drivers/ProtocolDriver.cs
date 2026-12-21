namespace Dcim.Api.Modules.Collection.Drivers;

/// <summary>Where and how to reach one device. Secrets are already decrypted.</summary>
public sealed record DeviceTarget(
    string Protocol,
    string Host,
    int Port,
    int TimeoutMs,
    int Retries,
    string? SnmpVersion = null,
    string? Community = null,
    string? V3User = null,
    string? V3AuthProto = null,
    string? V3AuthSecret = null,
    string? V3PrivProto = null,
    string? V3PrivSecret = null,
    int? ModbusUnitId = null,
    int? BacnetDeviceInstance = null);

/// <summary>One point to read: its address and data type as stored on the point.</summary>
public sealed record PointAddress(long PointId, string Address, string DataType);

/// <summary>The raw number a device returned for a point (before scale and offset), or why it could not be read.</summary>
public sealed record RawReading(long PointId, double? Raw, string? Error)
{
    public static RawReading Ok(long id, double raw) => new(id, raw, null);
    public static RawReading Fail(long id, string error) => new(id, null, error);
}

/// <summary>The device could not be reached at all (timeout, refused, unknown host). Point-level problems are RawReading errors.</summary>
public sealed class DeviceUnreachableException(string message, Exception? inner = null) : Exception(message, inner);

/// <summary>
/// Reads present values from one device. Implementations batch requests (SNMP 20 OIDs, Modbus contiguous
/// registers) and return one reading per requested point, in any order.
/// </summary>
public interface IProtocolDriver
{
    string Protocol { get; }

    /// <summary>Checks an address for this protocol; returns an error message or null.</summary>
    string? ValidateAddress(string address, string dataType);

    Task<IReadOnlyList<RawReading>> ReadAsync(DeviceTarget target, IReadOnlyList<PointAddress> points, CancellationToken ct);
}

public static class Protocols
{
    public const string Snmp = "snmp", Modbus = "modbus", Bacnet = "bacnet";
    public static readonly string[] All = [Snmp, Modbus, Bacnet];
}

public static class DataTypes
{
    public static readonly string[] All = ["int16", "uint16", "int32", "uint32", "float32", "counter", "gauge", "real", "enum"];
}
