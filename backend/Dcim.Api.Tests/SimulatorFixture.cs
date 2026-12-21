using System.Net;
using System.Net.Sockets;
using Dcim.DeviceSimulator;

namespace Dcim.Api.Tests;

/// <summary>The device simulator in-process: Modbus and SNMP on free ports, BACnet on a fixed test port.</summary>
public sealed class SimulatorFixture : IAsyncLifetime
{
    public const int BacnetPort = 47819;
    private readonly CancellationTokenSource _stop = new();
    private Task _running = Task.CompletedTask;

    public World World { get; } = new(TimeProvider.System);
    public ModbusServer Modbus { get; private set; } = null!;
    public SnmpAgent Snmp { get; private set; } = null!;
    public BacnetServer Bacnet { get; private set; } = null!;

    public ValueTask InitializeAsync()
    {
        World.OutageOverride = false;
        Modbus = new ModbusServer(World, IPAddress.Loopback, 0);
        Snmp = new SnmpAgent(World, IPAddress.Loopback, 0);
        Bacnet = new BacnetServer(World, "127.0.0.1", BacnetPort);
        Modbus.Start();
        Snmp.Start();
        Bacnet.Start();
        _running = Task.WhenAll(Modbus.RunAsync(_stop.Token), Snmp.RunAsync(_stop.Token));
        return ValueTask.CompletedTask;
    }

    public async ValueTask DisposeAsync()
    {
        await _stop.CancelAsync();
        await _running;
        Bacnet.Dispose();
        _stop.Dispose();
    }

    /// <summary>A loopback port nothing listens on (bound and released).</summary>
    public static int ClosedTcpPort()
    {
        var l = new TcpListener(IPAddress.Loopback, 0);
        l.Start();
        var port = ((IPEndPoint)l.LocalEndpoint).Port;
        l.Stop();
        return port;
    }

    public static int ClosedUdpPort()
    {
        using var u = new UdpClient(new IPEndPoint(IPAddress.Loopback, 0));
        return ((IPEndPoint)u.Client.LocalEndPoint!).Port;
    }
}

/// <summary>A clock stopped at one instant.</summary>
public sealed class FixedClock(DateTimeOffset now) : TimeProvider
{
    public DateTimeOffset Now { get; set; } = now;
    public override DateTimeOffset GetUtcNow() => Now;
}
