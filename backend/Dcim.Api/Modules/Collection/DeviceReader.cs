using System.Diagnostics;
using Dcim.Api.Database.Entities;
using Dcim.Api.Modules.Collection.Drivers;
using Microsoft.AspNetCore.DataProtection;

namespace Dcim.Api.Modules.Collection;

public sealed class CollectionOptions
{
    /// <summary>Turns the background poller on or off (tests switch it off and poll on demand).</summary>
    public bool Enabled { get; set; } = true;
    /// <summary>Devices polled at the same time.</summary>
    public int MaxConcurrentDevices { get; set; } = 16;
    /// <summary>Consecutive failed polls before a device is shown offline.</summary>
    public int OfflineAfterFailures { get; set; } = 3;
    public BacnetOptions Bacnet { get; set; } = new();

    public sealed class BacnetOptions
    {
        public string LocalAddress { get; set; } = "127.0.0.1";
        /// <summary>0 = any free port.</summary>
        public int LocalPort { get; set; }
    }
}

/// <summary>Encrypts device secrets (SNMP community, v3 passphrases) with Data Protection before they are stored.</summary>
public sealed class DeviceSecrets(IDataProtectionProvider provider)
{
    private readonly IDataProtector _protector = provider.CreateProtector("Dcim.DeviceSecrets.v1");

    public string? Protect(string? plain) => string.IsNullOrEmpty(plain) ? null : _protector.Protect(plain);

    /// <summary>Decrypts; a value that was stored in clear text (e.g. hand-written seed) is returned as is.</summary>
    public string? Unprotect(string? stored)
    {
        if (string.IsNullOrEmpty(stored)) return null;
        try { return _protector.Unprotect(stored); }
        catch (System.Security.Cryptography.CryptographicException) { return stored; }
    }
}

/// <summary>One point after scale/offset: a value with an optional label, or an error.</summary>
public sealed record PointResult(long PointId, double? Value, string? Text, string? Error);

/// <summary>Result of reading every point of one device once.</summary>
public sealed record DeviceRead(bool Reached, string? Error, int DurationMs, IReadOnlyList<PointResult> Points);

/// <summary>Turns a device row and its points into driver calls and engineering values.</summary>
public sealed class DeviceReader(IEnumerable<IProtocolDriver> drivers, DeviceSecrets secrets)
{
    private readonly Dictionary<string, IProtocolDriver> _drivers = drivers.ToDictionary(d => d.Protocol);

    public IProtocolDriver Driver(string protocol) =>
        _drivers.TryGetValue(protocol, out var d) ? d : throw new InvalidOperationException($"No driver for {protocol}.");

    public DeviceTarget Target(DeviceConnection d) => new(d.Protocol, d.Host, d.Port, d.TimeoutMs, d.Retries,
        d.SnmpVersion, secrets.Unprotect(d.Community), d.V3User, d.V3AuthProto, secrets.Unprotect(d.V3AuthSecret),
        d.V3PrivProto, secrets.Unprotect(d.V3PrivSecret), d.ModbusUnitId, d.BacnetDeviceInstance);

    public async Task<DeviceRead> ReadAsync(DeviceConnection device, IReadOnlyList<Point> points, CancellationToken ct)
    {
        var watch = Stopwatch.StartNew();
        if (points.Count == 0) return new DeviceRead(true, null, 0, []);
        try
        {
            var raw = await Driver(device.Protocol).ReadAsync(Target(device),
                [.. points.Select(p => new PointAddress(p.Id, p.Address, p.DataType))], ct);
            var byId = points.ToDictionary(p => p.Id);
            var results = raw.Select(r => r.Raw is { } v && byId.TryGetValue(r.PointId, out var p)
                    ? Engineering(p, v)
                    : new PointResult(r.PointId, null, null, r.Error ?? "No value."))
                .ToList();
            return new DeviceRead(true, null, (int)watch.ElapsedMilliseconds, results);
        }
        catch (DeviceUnreachableException e)
        {
            return new DeviceRead(false, e.Message, (int)watch.ElapsedMilliseconds,
                [.. points.Select(p => new PointResult(p.Id, null, null, e.Message))]);
        }
    }

    public static PointResult Engineering(Point p, double raw)
    {
        var value = Math.Round(raw * p.Scale + p.Offset, 6);
        return new PointResult(p.Id, value, p.DataType == "enum" ? EnumLabels.For(p.Role, value) : null, null);
    }
}

/// <summary>Labels for enum points, by role. Codes are the ones the demo devices use (docs/SIMULATOR.md).</summary>
public static class EnumLabels
{
    private static readonly Dictionary<string, Dictionary<int, string>> ByRole = new()
    {
        ["ups_mode"] = new() { [1] = "Online", [2] = "On battery", [3] = "Bypass" },
        ["gen_status"] = new() { [0] = "Stopped", [1] = "Running" },
        ["gen_mode"] = new() { [0] = "Off", [1] = "Manual", [2] = "Auto" },
        ["gen_ats_position"] = new() { [1] = "Mains", [2] = "Generator" },
        ["crac_status"] = new() { [0] = "Stopped", [1] = "Running" },
    };

    public static string? For(string role, double value)
    {
        var code = (int)Math.Round(value);
        if (role.EndsWith("_alarm", StringComparison.Ordinal)) return code == 0 ? "Normal" : "Alarm";
        return ByRole.TryGetValue(role, out var labels) && labels.TryGetValue(code, out var label) ? label : null;
    }
}
