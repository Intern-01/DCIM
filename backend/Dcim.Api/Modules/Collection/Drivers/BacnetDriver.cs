using System.IO.BACnet;
using Microsoft.Extensions.Options;

namespace Dcim.Api.Modules.Collection.Drivers;

/// <summary>
/// BACnet/IP ReadProperty present-value. Address = object-type:instance, e.g. analog-value:1, binary-input:3, multi-state-value:2.
/// One UDP client is shared by all devices (reads are serialised); it binds Collection:Bacnet:LocalAddress / LocalPort.
/// </summary>
public sealed class BacnetDriver(IOptions<CollectionOptions> options, ILogger<BacnetDriver> log) : IProtocolDriver, IDisposable
{
    private static readonly Dictionary<string, BacnetObjectTypes> Types = new(StringComparer.OrdinalIgnoreCase)
    {
        ["analog-input"] = BacnetObjectTypes.OBJECT_ANALOG_INPUT,
        ["analog-output"] = BacnetObjectTypes.OBJECT_ANALOG_OUTPUT,
        ["analog-value"] = BacnetObjectTypes.OBJECT_ANALOG_VALUE,
        ["binary-input"] = BacnetObjectTypes.OBJECT_BINARY_INPUT,
        ["binary-output"] = BacnetObjectTypes.OBJECT_BINARY_OUTPUT,
        ["binary-value"] = BacnetObjectTypes.OBJECT_BINARY_VALUE,
        ["multi-state-input"] = BacnetObjectTypes.OBJECT_MULTI_STATE_INPUT,
        ["multi-state-output"] = BacnetObjectTypes.OBJECT_MULTI_STATE_OUTPUT,
        ["multi-state-value"] = BacnetObjectTypes.OBJECT_MULTI_STATE_VALUE,
    };

    private readonly SemaphoreSlim _gate = new(1, 1);
    private BacnetClient? _client;

    public string Protocol => Protocols.Bacnet;

    public static BacnetObjectId? Parse(string address)
    {
        var parts = address.Trim().Split(':');
        return parts.Length == 2 && Types.TryGetValue(parts[0], out var type) && uint.TryParse(parts[1], out var instance) && instance < 4194303
            ? new BacnetObjectId(type, instance) : null;
    }

    public string? ValidateAddress(string address, string dataType)
    {
        if (dataType is not ("real" or "enum" or "uint32" or "int32" or "float32"))
            return $"Data type {dataType} does not apply to BACnet (use real or enum).";
        return Parse(address) is null ? $"'{address}' is not a BACnet object (e.g. analog-value:1, binary-input:2)." : null;
    }

    public async Task<IReadOnlyList<RawReading>> ReadAsync(DeviceTarget target, IReadOnlyList<PointAddress> points, CancellationToken ct)
    {
        await _gate.WaitAsync(ct);
        try
        {
            var client = Client();
            client.Timeout = target.TimeoutMs;
            client.Retries = target.Retries;
            var address = new BacnetAddress(BacnetAddressTypes.IP, $"{target.Host}:{target.Port}");
            var results = new List<RawReading>(points.Count);
            var answered = 0;

            foreach (var p in points)
            {
                ct.ThrowIfCancellationRequested();
                var id = Parse(p.Address);
                if (id is null) { results.Add(RawReading.Fail(p.PointId, $"'{p.Address}' is not a BACnet object.")); continue; }

                IList<BacnetValue>? values;
                try
                {
                    values = await Task.Run(() => client.ReadPropertyRequest(address, id.Value, BacnetPropertyIds.PROP_PRESENT_VALUE, out var v)
                        ? v : null, ct);
                }
                catch (Exception e) when (e is not OperationCanceledException)
                {
                    // The library throws when the device answers with an error PDU: the device is there, the object is not.
                    answered++;
                    results.Add(RawReading.Fail(p.PointId, e.Message.Replace("Error from device: ", "")));
                    continue;
                }
                if (values is { Count: > 0 } && ToDouble(values[0].Value) is { } number)
                {
                    answered++;
                    results.Add(RawReading.Ok(p.PointId, number));
                }
                else results.Add(RawReading.Fail(p.PointId, $"No present-value for {p.Address}."));
            }

            if (answered == 0 && points.Count > 0)
                throw new DeviceUnreachableException($"No BACnet answer from {target.Host}:{target.Port} (device {target.BacnetDeviceInstance}).");
            return results;
        }
        finally { _gate.Release(); }
    }

    private static double? ToDouble(object? value) => value switch
    {
        float f => f,
        double d => d,
        uint u => u,
        int i => i,
        bool b => b ? 1 : 0,
        byte b => b,
        _ => null,
    };

    private BacnetClient Client()
    {
        if (_client is not null) return _client;
        var o = options.Value.Bacnet;
        var transport = new BacnetIpUdpProtocolTransport(o.LocalPort, useExclusivePort: true, dontFragment: false, maxPayload: 1472,
            localEndpointIp: o.LocalAddress);
        var client = new BacnetClient(transport);
        client.Start();
        log.LogInformation("BACnet client bound to {Address}:{Port}", o.LocalAddress, o.LocalPort);
        return _client = client;
    }

    public void Dispose()
    {
        _client?.Dispose();
        _gate.Dispose();
    }
}
