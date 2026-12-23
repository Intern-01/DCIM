using System.Net;
using System.Net.Sockets;
using Lextm.SharpSnmpLib;
using Lextm.SharpSnmpLib.Messaging;
using Lextm.SharpSnmpLib.Security;

namespace Dcim.DeviceSimulator;

/// <summary>
/// SNMP v1/v2c agent answering GET for the demo enterprise tree 1.3.6.1.4.1.55555 (any community).
/// .1.n.1 temp ×10, .1.n.2 humidity ×10 (Integer32; n = rack 1–20, 100 + rack for its foot, 200 + rack for its top, 21–26 rooms;
/// racks 21–200: 1000 + rack, 2000 + rack, 3000 + rack; rear of any rack: 4000 + rack) · .2.n.1–4 rack PDU kW ×100, A ×100, V ×10 (Gauge32), kWh ×10 (Counter32)
/// · .3.n.1–4 floor PDU, same layout · .4.n.1–4 server: inlet °C ×10, CPU °C ×10 (Integer32), W (Gauge32), alarm (n = 100 × rack + number in the rack).
/// </summary>
public sealed class SnmpAgent(World world, IPAddress bind, int port)
{
    public const string Root = "1.3.6.1.4.1.55555";
    private UdpClient? _udp;
    private readonly UserRegistry _users = new();

    public int Port => ((IPEndPoint?)_udp?.Client.LocalEndPoint)?.Port ?? port;

    public void Start() => _udp = new UdpClient(new IPEndPoint(bind, port));

    /// <summary>The value for one OID, or null when the agent has no such object.</summary>
    public ISnmpData? Value(string oid)
    {
        if (!oid.StartsWith(Root + ".", StringComparison.Ordinal)) return null;
        var parts = oid[(Root.Length + 1)..].Split('.');
        if (parts.Length != 3 || !int.TryParse(parts[0], out var table) || !int.TryParse(parts[1], out var n) ||
            !int.TryParse(parts[2], out var column)) return null;

        return (table, column) switch
        {
            (1, 1) when n is >= 1 and <= 20 => new Integer32((int)Math.Round(world.RackInletC(n) * 10)),
            (1, 2) when n is >= 1 and <= 20 => new Integer32((int)Math.Round(world.RackHumidity(n) * 10)),
            (1, 1) when n is >= 101 and <= 120 => new Integer32((int)Math.Round(world.RackInletBottomC(n - 100) * 10)),
            (1, 2) when n is >= 101 and <= 120 => new Integer32((int)Math.Round(world.RackBottomHumidity(n - 100) * 10)),
            (1, 1) when n is >= 201 and <= 220 => new Integer32((int)Math.Round(world.RackInletTopC(n - 200) * 10)),
            (1, 2) when n is >= 201 and <= 220 => new Integer32((int)Math.Round(world.RackTopHumidity(n - 200) * 10)),
            (1, 1) when n is > 1020 and <= 1000 + World.Racks => new Integer32((int)Math.Round(world.RackInletC(n - 1000) * 10)),
            (1, 2) when n is > 1020 and <= 1000 + World.Racks => new Integer32((int)Math.Round(world.RackHumidity(n - 1000) * 10)),
            (1, 1) when n is > 2020 and <= 2000 + World.Racks => new Integer32((int)Math.Round(world.RackInletBottomC(n - 2000) * 10)),
            (1, 2) when n is > 2020 and <= 2000 + World.Racks => new Integer32((int)Math.Round(world.RackBottomHumidity(n - 2000) * 10)),
            (1, 1) when n is > 3020 and <= 3000 + World.Racks => new Integer32((int)Math.Round(world.RackInletTopC(n - 3000) * 10)),
            (1, 2) when n is > 3020 and <= 3000 + World.Racks => new Integer32((int)Math.Round(world.RackTopHumidity(n - 3000) * 10)),
            (1, 1) when n is > 4000 and <= 4000 + World.Racks => new Integer32((int)Math.Round(world.RackOutletC(n - 4000) * 10)),
            (1, 2) when n is > 4000 and <= 4000 + World.Racks => new Integer32((int)Math.Round(world.RackOutletHumidity(n - 4000) * 10)),
            (1, 1) when n is >= 21 and <= 26 => new Integer32((int)Math.Round(world.RoomC(n) * 10)),
            (1, 2) when n is >= 21 and <= 26 => new Integer32((int)Math.Round(world.RoomHumidity(n) * 10)),
            (2, _) when n is >= 1 and <= 2 * World.Racks => RackPdu((n + 1) / 2, n % 2 == 1 ? 'A' : 'B', column),
            (3, _) when n is >= 1 and <= World.FloorPdus => FloorPdu(n, column),
            (4, _) when n / 100 is >= 1 and <= World.Racks && n % 100 is >= 1 and <= World.ServersPerRack => Server(n / 100, n % 100, column),
            _ => null,
        };
    }

    private ISnmpData? Server(int r, int k, int column) => column switch
    {
        1 => new Integer32((int)Math.Round(world.ServerInletC(r, k) * 10)),
        2 => new Integer32((int)Math.Round(world.ServerCpuC(r, k) * 10)),
        3 => new Gauge32((uint)Math.Round(world.ServerW(r, k))),
        4 => new Integer32(world.ServerAlarm(r, k)),
        _ => null,
    };

    private ISnmpData? RackPdu(int r, char feed, int column) => column switch
    {
        1 => new Gauge32((uint)Math.Round(world.RackPduKw(r, feed) * 100)),
        2 => new Gauge32((uint)Math.Round(world.RackPduAmps(r, feed) * 100)),
        3 => new Gauge32((uint)Math.Round(world.RackPduVolts(r, feed) * 10)),
        4 => new Counter32((uint)(world.RackPduKwh(r, feed) * 10 % uint.MaxValue)),
        _ => null,
    };

    private ISnmpData? FloorPdu(int n, int column) => column switch
    {
        1 => new Gauge32((uint)Math.Round(world.FloorPduKw(n) * 100)),
        2 => new Gauge32((uint)Math.Round(world.FloorPduAmps(n) * 100)),
        3 => new Gauge32((uint)Math.Round(world.FloorPduVolts(n) * 10)),
        4 => new Counter32((uint)(world.FloorPduKwh(n) * 10 % uint.MaxValue)),
        _ => null,
    };

    public async Task RunAsync(CancellationToken ct)
    {
        if (_udp is null) Start();
        var udp = _udp!;
        try
        {
            while (!ct.IsCancellationRequested)
            {
                var packet = await udp.ReceiveAsync(ct);
                var reply = Answer(packet.Buffer);
                if (reply is not null) await udp.SendAsync(reply, packet.RemoteEndPoint, ct);
            }
        }
        catch (OperationCanceledException) { }
        finally { udp.Dispose(); }
    }

    /// <summary>Builds the response datagram for a request datagram; null when it is not a v1/v2c GET.</summary>
    public byte[]? Answer(byte[] datagram)
    {
        ISnmpMessage request;
        try { request = MessageFactory.ParseMessages(datagram, _users)[0]; }
        catch (Exception e) when (e is SnmpException or ArgumentException or IndexOutOfRangeException) { return null; }
        if (request.Version == VersionCode.V3 || request.TypeCode() != SnmpType.GetRequestPdu) return null;

        var variables = new List<Variable>();
        var error = ErrorCode.NoError;
        var errorIndex = 0;
        var asked = request.Pdu().Variables;
        for (var i = 0; i < asked.Count; i++)
        {
            var data = Value(asked[i].Id.ToString());
            if (data is null)
            {
                if (request.Version == VersionCode.V1)
                {
                    error = ErrorCode.NoSuchName;
                    errorIndex = i + 1;
                    variables = [.. asked];
                    break;
                }
                data = new NoSuchObject();
            }
            variables.Add(new Variable(asked[i].Id, data));
        }

        var response = new ResponseMessage(request.RequestId(), request.Version, request.Parameters.UserName,
            error, errorIndex, variables);
        return response.ToBytes();
    }
}
