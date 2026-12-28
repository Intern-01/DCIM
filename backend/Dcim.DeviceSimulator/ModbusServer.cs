using System.Buffers.Binary;
using System.Net;
using System.Net.Sockets;

namespace Dcim.DeviceSimulator;

/// <summary>
/// Minimal Modbus TCP slave: function 3 (holding) and 4 (input) read the same map, starting at 40001 / 30001.
/// Unit 1 = UPS-1, 2 = UPS-2, 3 = GEN-1, 4 = CRAC-1, 5 = UPS-3, 6 = UPS-4, 7 = GEN-2, 13–22 = CRAC-3 … CRAC-12. Values are scaled integers as in the model point templates.
/// </summary>
public sealed class ModbusServer(World world, IPAddress bind, int port)
{
    private TcpListener? _listener;

    /// <summary>The port actually bound (useful when started on port 0).</summary>
    public int Port => ((IPEndPoint?)_listener?.LocalEndpoint)?.Port ?? port;

    /// <summary>Registers of a unit, index 0 = 40001; null = no such unit.</summary>
    public ushort[]? Registers(byte unit) => unit switch
    {
        1 or 2 => Ups(unit),
        3 => Generator(1),
        4 => Crac(1),
        5 or 6 => Ups(unit - 2),
        7 => Generator(2),
        >= 13 and <= 10 + World.Cracs => Crac(unit - 10),
        _ => null,
    };

    private ushort[] Ups(int u) =>
    [
        (ushort)world.UpsMode(u),                       // 40001 mode
        U16(world.UpsLoadPct(u)),                       // 40002 load %
        U16(world.UpsBatteryPct(u)),                    // 40003 battery %
        U16(world.UpsRuntimeMin(u)),                    // 40004 runtime min
        U16(world.UpsInputVolts(u) * 10),               // 40005 input V ×10
        U16(world.UpsOutputVolts(u) * 10),              // 40006 output V ×10
        U16(world.UpsOutputAmps(u) * 10),               // 40007 output A ×10
        U16(world.UpsFrequency(u) * 100),               // 40008 Hz ×100
        U16(world.UpsOutputKw(u) * 10),                 // 40009 kW ×10
        (ushort)world.UpsAlarm(u),                      // 40010 alarm
        U16(world.UpsBatteryC(u) * 10),                 // 40011 battery °C ×10
    ];

    private ushort[] Generator(int g)
    {
        var hours = (uint)Math.Round(world.GenRunHours);
        return
        [
            (ushort)world.GenStatus,                    // 40001 status
            (ushort)world.GenMode,                      // 40002 mode
            U16(world.GenFuelPct),                      // 40003 fuel %
            U16(world.GenBatteryVolts * 10),            // 40004 starter battery V ×10
            (ushort)(hours >> 16), (ushort)hours,       // 40005–40006 run hours (uint32, high word first)
            U16(world.GenOutputVolts * 10),             // 40007 V ×10
            U16(world.GenOutputAmps(g) * 10),              // 40008 A ×10
            U16(world.GenOutputKw(g) * 10),                // 40009 kW ×10
            U16(world.GenFrequency * 100),              // 40010 Hz ×100
            U16(world.GenEngineC * 10),                 // 40011 engine °C ×10
            U16(world.GenOilKpa),                       // 40012 oil kPa
            (ushort)world.GenAlarm,                     // 40013 alarm
            (ushort)world.GenAts,                       // 40014 ATS position
        ];
    }

    private ushort[] Crac(int c) =>
    [
        (ushort)world.CracStatus(c),                    // 40001 status
        I16(world.CracSupplyC(c) * 10),                 // 40002 supply °C ×10 (int16)
        I16(world.CracReturnC(c) * 10),                 // 40003 return °C ×10 (int16)
        U16(world.CracHumidity(c) * 10),                // 40004 humidity % ×10
        (ushort)world.CracAlarm(c),                     // 40005 alarm
        U16(world.CracFanPct(c)),                       // 40006 fan speed %
        U16(world.CracCoolingPct(c)),                   // 40007 cooling output %
    ];

    private static ushort U16(double v) => (ushort)Math.Clamp(Math.Round(v), 0, ushort.MaxValue);
    private static ushort I16(double v) => unchecked((ushort)(short)Math.Clamp(Math.Round(v), short.MinValue, short.MaxValue));

    public void Start()
    {
        _listener = new TcpListener(bind, port);
        _listener.Start(64);
    }

    public async Task RunAsync(CancellationToken ct)
    {
        if (_listener is null) Start();
        var listener = _listener!;
        try
        {
            while (!ct.IsCancellationRequested)
            {
                var client = await listener.AcceptTcpClientAsync(ct);
                _ = ServeAsync(client, ct);
            }
        }
        catch (OperationCanceledException) { }
        finally { listener.Stop(); }
    }

    private async Task ServeAsync(TcpClient client, CancellationToken ct)
    {
        using (client)
        {
            var stream = client.GetStream();
            var header = new byte[7];
            try
            {
                while (!ct.IsCancellationRequested)
                {
                    await stream.ReadExactlyAsync(header, ct);
                    var length = BinaryPrimitives.ReadUInt16BigEndian(header.AsSpan(4));
                    if (length is < 2 or > 254) return;
                    var pdu = new byte[length - 1];
                    await stream.ReadExactlyAsync(pdu, ct);
                    var reply = Handle(header[6], pdu);
                    var packet = new byte[7 + reply.Length];
                    header.AsSpan(0, 4).CopyTo(packet);                      // transaction + protocol id
                    BinaryPrimitives.WriteUInt16BigEndian(packet.AsSpan(4), (ushort)(reply.Length + 1));
                    packet[6] = header[6];                                   // unit id
                    reply.CopyTo(packet, 7);
                    await stream.WriteAsync(packet, ct);
                }
            }
            catch (Exception e) when (e is IOException or EndOfStreamException or OperationCanceledException or SocketException) { }
        }
    }

    /// <summary>Answers one request PDU (function code + data); returns the response PDU.</summary>
    public byte[] Handle(byte unit, byte[] pdu)
    {
        var function = pdu[0];
        if (function is not (3 or 4)) return [(byte)(function | 0x80), 1];         // illegal function
        if (pdu.Length != 5) return [(byte)(function | 0x80), 3];                  // illegal data value
        var registers = Registers(unit);
        if (registers is null) return [(byte)(function | 0x80), 11];               // gateway target failed to respond
        var start = BinaryPrimitives.ReadUInt16BigEndian(pdu.AsSpan(1));
        var count = BinaryPrimitives.ReadUInt16BigEndian(pdu.AsSpan(3));
        if (count is < 1 or > 125) return [(byte)(function | 0x80), 3];
        if (start + count > registers.Length) return [(byte)(function | 0x80), 2]; // illegal data address
        var reply = new byte[2 + count * 2];
        reply[0] = function;
        reply[1] = (byte)(count * 2);
        for (var i = 0; i < count; i++)
            BinaryPrimitives.WriteUInt16BigEndian(reply.AsSpan(2 + i * 2), registers[start + i]);
        return reply;
    }
}
