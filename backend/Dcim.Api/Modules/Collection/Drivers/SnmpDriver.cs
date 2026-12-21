using System.Net;
using System.Net.Sockets;
using Lextm.SharpSnmpLib;
using Lextm.SharpSnmpLib.Messaging;
using Lextm.SharpSnmpLib.Security;

namespace Dcim.Api.Modules.Collection.Drivers;

/// <summary>SNMP v1 / v2c / v3 GET, up to 20 OIDs per request. Address = numeric OID.</summary>
public sealed class SnmpDriver : IProtocolDriver
{
    public const int MaxOidsPerRequest = 20;
    public string Protocol => Protocols.Snmp;

    public string? ValidateAddress(string address, string dataType)
    {
        var oid = address.Trim().TrimStart('.');
        var parts = oid.Split('.');
        if (parts.Length < 2 || parts.Any(p => !uint.TryParse(p, out _))) return $"'{address}' is not a numeric OID.";
        return dataType is "int16" or "uint16" or "int32" or "uint32" or "counter" or "gauge" or "enum" or "real" or "float32"
            ? null : $"Data type {dataType} does not apply to SNMP.";
    }

    public async Task<IReadOnlyList<RawReading>> ReadAsync(DeviceTarget target, IReadOnlyList<PointAddress> points, CancellationToken ct)
    {
        var endpoint = new IPEndPoint(await ResolveAsync(target.Host, ct), target.Port);
        var session = target.SnmpVersion == "v3" ? await V3Session.OpenAsync(target, endpoint, ct) : null;
        var byOid = points.GroupBy(p => Normalize(p.Address)).ToDictionary(g => g.Key, g => g.ToList());
        var results = new List<RawReading>(points.Count);

        foreach (var chunk in byOid.Keys.Chunk(MaxOidsPerRequest))
        {
            var answers = await GetAsync(target, endpoint, session, [.. chunk], ct);
            foreach (var oid in chunk)
            foreach (var point in byOid[oid])
                results.Add(answers.TryGetValue(oid, out var a)
                    ? a.Error is null ? RawReading.Ok(point.PointId, a.Value!.Value) : RawReading.Fail(point.PointId, a.Error)
                    : RawReading.Fail(point.PointId, "No answer for this OID."));
        }
        return results;
    }

    private static string Normalize(string address) => address.Trim().TrimStart('.');

    private sealed record Answer(double? Value, string? Error);

    private static async Task<Dictionary<string, Answer>> GetAsync(DeviceTarget target, IPEndPoint endpoint, V3Session? v3,
        List<string> oids, CancellationToken ct)
    {
        var answers = new Dictionary<string, Answer>(StringComparer.Ordinal);
        var pending = oids.ToList();
        while (pending.Count > 0)
        {
            var variables = pending.Select(o => new Variable(new ObjectIdentifier(o))).ToList();
            var reply = await RetryAsync(target, endpoint, token => v3 is not null
                ? v3.GetAsync(variables, token)
                : new GetRequestMessage(Messenger.NextRequestId, target.SnmpVersion == "v1" ? VersionCode.V1 : VersionCode.V2,
                    new OctetString(string.IsNullOrEmpty(target.Community) ? "public" : target.Community), variables)
                    .GetResponseAsync(endpoint, token), ct);

            if (reply is ReportMessage) throw new DeviceUnreachableException("The device refused the SNMPv3 credentials.");
            var pdu = reply.Pdu();
            var status = pdu.ErrorStatus.ToErrorCode();
            if (status == ErrorCode.NoError)
            {
                foreach (var v in pdu.Variables) answers[v.Id.ToString()] = Decode(v.Data);
                return answers;
            }
            var index = pdu.ErrorIndex.ToInt32();
            if (status == ErrorCode.NoSuchName && index >= 1 && index <= pending.Count)
            {
                answers[pending[index - 1]] = new Answer(null, "No such object on the device.");
                pending.RemoveAt(index - 1);
                continue;
            }
            foreach (var oid in pending) answers[oid] = new Answer(null, $"Device answered {status}.");
            return answers;
        }
        return answers;
    }

    private static Answer Decode(ISnmpData data) => data switch
    {
        Integer32 v => new(v.ToInt32(), null),
        Counter32 v => new(v.ToUInt32(), null),
        Gauge32 v => new(v.ToUInt32(), null),
        TimeTicks v => new(v.ToUInt32(), null),
        Counter64 v => new(v.ToUInt64(), null),
        OctetString v when double.TryParse(v.ToString(), System.Globalization.NumberStyles.Float,
            System.Globalization.CultureInfo.InvariantCulture, out var d) => new(d, null),
        NoSuchObject or NoSuchInstance or EndOfMibView => new(null, "No such object on the device."),
        _ => new(null, $"{data.TypeCode} is not a number."),
    };

    private static async Task<T> RetryAsync<T>(DeviceTarget target, IPEndPoint endpoint, Func<CancellationToken, Task<T>> send, CancellationToken ct)
    {
        for (var attempt = 0; ; attempt++)
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeout.CancelAfter(target.TimeoutMs);
            try { return await send(timeout.Token); }
            catch (OperationCanceledException) when (!ct.IsCancellationRequested)
            {
                if (attempt >= target.Retries)
                    throw new DeviceUnreachableException($"No answer from {endpoint} within {target.TimeoutMs} ms ({attempt + 1} attempts).");
            }
            catch (SocketException e) { throw new DeviceUnreachableException($"{endpoint}: {e.Message}", e); }
            catch (SnmpException e) { throw new DeviceUnreachableException($"Unreadable answer from {endpoint}: {e.Message}", e); }
        }
    }

    private static async Task<IPAddress> ResolveAsync(string host, CancellationToken ct)
    {
        if (IPAddress.TryParse(host, out var ip)) return ip;
        try
        {
            var all = await Dns.GetHostAddressesAsync(host, ct);
            return all.FirstOrDefault(a => a.AddressFamily == AddressFamily.InterNetwork) ?? all.FirstOrDefault()
                ?? throw new DeviceUnreachableException($"{host} has no address.");
        }
        catch (SocketException e) { throw new DeviceUnreachableException($"{host} could not be resolved.", e); }
    }

    /// <summary>SNMPv3 user-based security: engine discovery once per read, then authenticated (and optionally encrypted) GETs.</summary>
    private sealed class V3Session
    {
        private readonly DeviceTarget _target;
        private readonly IPEndPoint _endpoint;
        private readonly IPrivacyProvider _privacy;
        private readonly ISnmpMessage _report;
        private readonly UserRegistry _users = new();

        private V3Session(DeviceTarget target, IPEndPoint endpoint, IPrivacyProvider privacy, ISnmpMessage report)
        {
            _target = target; _endpoint = endpoint; _privacy = privacy; _report = report;
            _users.Add(new OctetString(target.V3User ?? ""), privacy);
        }

        public static async Task<V3Session> OpenAsync(DeviceTarget target, IPEndPoint endpoint, CancellationToken ct)
        {
            if (string.IsNullOrEmpty(target.V3User)) throw new DeviceUnreachableException("SNMPv3 needs a user.");
            var report = await RetryAsync(target, endpoint,
                token => Messenger.GetNextDiscovery(SnmpType.GetRequestPdu).GetResponseAsync(endpoint, token), ct);
            return new V3Session(target, endpoint, Privacy(target), report);
        }

        public Task<ISnmpMessage> GetAsync(IList<Variable> variables, CancellationToken ct) =>
            new GetRequestMessage(VersionCode.V3, Messenger.NextMessageId, Messenger.NextRequestId, new OctetString(_target.V3User ?? ""),
                OctetString.Empty, variables, _privacy, Messenger.MaxMessageSize, _report).GetResponseAsync(_endpoint, _users, ct);

#pragma warning disable CS0618 // MD5/DES are obsolete but still found on older PDUs
        private static IPrivacyProvider Privacy(DeviceTarget t)
        {
            IAuthenticationProvider auth = (t.V3AuthProto ?? "").ToUpperInvariant() switch
            {
                "MD5" => new MD5AuthenticationProvider(new OctetString(t.V3AuthSecret ?? "")),
                "SHA" or "SHA1" => new SHA1AuthenticationProvider(new OctetString(t.V3AuthSecret ?? "")),
                "SHA256" => new SHA256AuthenticationProvider(new OctetString(t.V3AuthSecret ?? "")),
                "SHA384" => new SHA384AuthenticationProvider(new OctetString(t.V3AuthSecret ?? "")),
                "SHA512" => new SHA512AuthenticationProvider(new OctetString(t.V3AuthSecret ?? "")),
                _ => DefaultAuthenticationProvider.Instance,
            };
            return (t.V3PrivProto ?? "").ToUpperInvariant() switch
            {
                "DES" => new DESPrivacyProvider(new OctetString(t.V3PrivSecret ?? ""), auth),
                "AES" or "AES128" => new AESPrivacyProvider(new OctetString(t.V3PrivSecret ?? ""), auth),
                "AES192" => new AES192PrivacyProvider(new OctetString(t.V3PrivSecret ?? ""), auth),
                "AES256" => new AES256PrivacyProvider(new OctetString(t.V3PrivSecret ?? ""), auth),
                _ => new DefaultPrivacyProvider(auth),
            };
        }
#pragma warning restore CS0618
    }
}
