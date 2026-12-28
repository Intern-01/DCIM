// Dcim.DeviceSimulator — plays every seeded device on 127.0.0.1 so the API can poll something real.
//   dotnet run --project backend/Dcim.DeviceSimulator [--outage on|off]
// Ports: Modbus TCP 1502 · SNMP 16100/udp · BACnet/IP 47809/udp. Map: docs/SIMULATOR.md.

using System.Net;

namespace Dcim.DeviceSimulator;

/// <summary>Entry point (a named class, not top-level statements, so tests can reference this project next to the API).</summary>
public static class SimulatorProgram
{
    public static async Task Main(string[] args)
    {
        var world = new World(TimeProvider.System);
        var outage = Arg("--outage");
        if (outage is "on" or "off") world.OutageOverride = outage == "on";

        var loopback = IPAddress.Loopback;
        var modbus = new ModbusServer(world, loopback, int.Parse(Arg("--modbus-port") ?? "1502"));
        var snmp = new SnmpAgent(world, loopback, int.Parse(Arg("--snmp-port") ?? "16100"));
        using var bacnet = new BacnetServer(world, "127.0.0.1", int.Parse(Arg("--bacnet-port") ?? "47809"));

        modbus.Start();
        snmp.Start();
        bacnet.Start();

        using var stop = new CancellationTokenSource();
        Console.CancelKeyPress += (_, e) => { e.Cancel = true; stop.Cancel(); };

        Console.WriteLine($"Modbus TCP  127.0.0.1:{modbus.Port}  units 1-4");
        Console.WriteLine($"SNMP v2c    127.0.0.1:{snmp.Port}/udp  {SnmpAgent.Root}");
        Console.WriteLine($"BACnet/IP   127.0.0.1:{Arg("--bacnet-port") ?? "47809"}/udp  device {BacnetServer.DeviceInstance}");
        Console.WriteLine("Ctrl+C to stop");

        var status = Task.Run(async () =>
        {
            var last = "";
            while (!stop.IsCancellationRequested)
            {
                var now = world.OnBattery ? "FAILED, UPS on battery" : world.OnGenerator ? "FAILED, on generator" : "normal";
                if (last != now)
                {
                    Console.WriteLine($"{DateTime.Now:HH:mm:ss}  utility {now}");
                    last = now;
                }
                try { await Task.Delay(1000, stop.Token); } catch (OperationCanceledException) { }
            }
        });

        await Task.WhenAll(modbus.RunAsync(stop.Token), snmp.RunAsync(stop.Token), status);

        string? Arg(string name)
        {
            var i = Array.IndexOf(args, name);
            return i >= 0 && i + 1 < args.Length ? args[i + 1] : null;
        }
    }
}
