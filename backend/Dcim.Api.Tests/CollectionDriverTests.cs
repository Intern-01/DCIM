using Dcim.Api.Modules.Collection;
using Dcim.Api.Modules.Collection.Drivers;
using Dcim.DeviceSimulator;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace Dcim.Api.Tests;

/// <summary>Simulator behaviour (no I/O).</summary>
public class SimulatorWorldTests
{
    private static readonly DateTimeOffset Hour = new(2026, 12, 21, 10, 0, 0, TimeSpan.Zero);

    [Fact]
    public void Outage_every_30_minutes_puts_the_UPS_on_battery_and_runs_the_generator()
    {
        var clock = new FixedClock(Hour.AddMinutes(5));
        var world = new World(clock);
        Assert.Equal(1, world.UpsMode(1));
        Assert.Equal(0, world.GenStatus);
        Assert.Equal(0, world.GenOutputKw);

        clock.Now = Hour.AddMinutes(10).AddSeconds(30);          // 30 s into the outage
        Assert.Equal(2, world.UpsMode(1));
        Assert.Equal(1, world.UpsAlarm(1));
        Assert.Equal(0, world.UpsInputVolts(1));
        Assert.Equal(1, world.GenStatus);
        Assert.True(world.GenOutputKw > 30);
        Assert.InRange(world.UpsBatteryPct(1), 97, 98.5);

        clock.Now = Hour.AddMinutes(12).AddSeconds(30);          // utility back 30 s ago, generator cooling down
        Assert.Equal(1, world.UpsMode(1));
        Assert.Equal(1, world.GenStatus);
        clock.Now = Hour.AddMinutes(13).AddSeconds(30);
        Assert.Equal(0, world.GenStatus);

        clock.Now = Hour.AddMinutes(41);                          // second outage of the hour
        Assert.Equal(2, world.UpsMode(2));
    }

    [Fact]
    public void Hot_spots_A04_and_B07_run_above_27C_and_the_rest_stay_below()
    {
        var clock = new FixedClock(Hour);
        var world = new World(clock);
        for (var minute = 0; minute < 24 * 60; minute += 37)
        {
            clock.Now = Hour.AddMinutes(minute);
            for (var r = 1; r <= World.Racks; r++)
            {
                var t = world.RackInletC(r);
                if (r is 4 or 17) Assert.True(t > 27, $"rack {r} at {t:F1} °C");
                else Assert.InRange(t, 20, 26.5);
            }
        }
    }

    [Fact]
    public void Floor_PDU_1_carries_B05_B_feed()
    {
        var world = new World(new FixedClock(Hour));
        double a = 0, b = 0;
        for (var r = 1; r <= World.Racks; r++) { a += world.RackPduKw(r, 'A'); if (r != 15) b += world.RackPduKw(r, 'B'); }
        Assert.Equal(a + world.RackPduKw(15, 'B'), world.FloorPduKw(1), 6);
        Assert.Equal(b, world.FloorPduKw(2), 6);
    }

    [Fact]
    public void Modbus_decoding_handles_signed_and_word_order()
    {
        Assert.Equal(-10, ModbusDriver.Decode([0xFFF6], "int16", false));
        Assert.Equal(65526, ModbusDriver.Decode([0xFFF6], "uint16", false));
        Assert.Equal(0x00010002, ModbusDriver.Decode([0x0001, 0x0002], "uint32", false));
        Assert.Equal(0x00020001, ModbusDriver.Decode([0x0001, 0x0002], "uint32", true));
        Assert.Equal(-2, ModbusDriver.Decode([0xFFFF, 0xFFFE], "int32", false));
        Assert.Equal(1.5f, (float)ModbusDriver.Decode([0x3FC0, 0x0000], "float32", false));
        Assert.Equal(new ModbusDriver.Register(false, 0, 1, false), ModbusDriver.Parse("40001", "uint16"));
        Assert.Equal(new ModbusDriver.Register(true, 9, 2, true), ModbusDriver.Parse("30010:lw", "float32"));
        Assert.Null(ModbusDriver.Parse("10001", "uint16"));
        Assert.Null(ModbusDriver.Parse("40001", "gauge"));
    }
}

/// <summary>Each driver against the in-process simulator.</summary>
public class CollectionDriverTests(SimulatorFixture sim) : IClassFixture<SimulatorFixture>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;
    private static PointAddress P(long id, string address, string type) => new(id, address, type);

    [Fact]
    public async Task Modbus_reads_a_UPS_block_and_the_generator_run_hours()
    {
        var driver = new ModbusDriver();
        var ups = new DeviceTarget("modbus", "127.0.0.1", sim.Modbus.Port, 2000, 0, ModbusUnitId: 1);
        var r = (await driver.ReadAsync(ups, [P(1, "40001", "enum"), P(2, "40002", "uint16"), P(8, "40008", "uint16"), P(9, "40009", "uint16")], Ct))
            .ToDictionary(x => x.PointId);
        Assert.All(r.Values, x => Assert.Null(x.Error));
        Assert.Equal(1, r[1].Raw);
        Assert.InRange(r[8].Raw!.Value, 4990, 5010);              // Hz × 100
        Assert.InRange(r[9].Raw!.Value / 10, 20, 80);              // kW

        var gen = ups with { ModbusUnitId = 3 };
        var hours = await driver.ReadAsync(gen, [P(5, "40005", "uint32")], Ct);
        Assert.InRange(hours[0].Raw!.Value, 400, 500);

        var crac = ups with { ModbusUnitId = 4 };
        var supply = await driver.ReadAsync(crac, [P(2, "40002", "int16")], Ct);
        Assert.InRange(supply[0].Raw!.Value / 10, 17, 20);
    }

    [Fact]
    public async Task Modbus_unknown_unit_is_a_point_error_and_a_closed_port_is_unreachable()
    {
        var driver = new ModbusDriver();
        var missing = new DeviceTarget("modbus", "127.0.0.1", sim.Modbus.Port, 1000, 0, ModbusUnitId: 9);
        var r = await driver.ReadAsync(missing, [P(1, "40001", "uint16")], Ct);
        Assert.Contains("exception", r[0].Error);

        var closed = missing with { Port = SimulatorFixture.ClosedTcpPort() };
        await Assert.ThrowsAsync<DeviceUnreachableException>(() => driver.ReadAsync(closed, [P(1, "40001", "uint16")], Ct));
    }

    [Fact]
    public async Task Snmp_reads_in_batches_of_20_and_reports_missing_oids_per_point()
    {
        var driver = new SnmpDriver();
        var target = new DeviceTarget("snmp", "127.0.0.1", sim.Snmp.Port, 2000, 0, SnmpVersion: "v2c");
        var points = Enumerable.Range(1, 25).Select(n => P(n, $"1.3.6.1.4.1.55555.1.{n}.1", "int32")).ToList();
        points.Add(P(99, "1.3.6.1.4.1.55555.9.9.9", "int32"));
        var r = (await driver.ReadAsync(target, points, Ct)).ToDictionary(x => x.PointId);

        Assert.Equal(26, r.Count);
        Assert.All(Enumerable.Range(1, 25), n => Assert.InRange(r[n].Raw!.Value / 10, 20, 30));
        Assert.True(r[4].Raw > 270);                                // A04 hot spot
        Assert.NotNull(r[99].Error);

        var kw = await driver.ReadAsync(target, [P(1, ".1.3.6.1.4.1.55555.2.1.1", "gauge")], Ct);
        Assert.InRange(kw[0].Raw!.Value / 100, 0.5, 4);
    }

    [Fact]
    public async Task Snmp_v1_and_a_closed_port()
    {
        var driver = new SnmpDriver();
        var v1 = new DeviceTarget("snmp", "127.0.0.1", sim.Snmp.Port, 2000, 0, SnmpVersion: "v1", Community: "private");
        var r = await driver.ReadAsync(v1, [P(1, "1.3.6.1.4.1.55555.3.1.1", "gauge"), P(2, "1.3.6.1.4.1.55555.3.7.1", "gauge")], Ct);
        Assert.InRange(r.Single(x => x.PointId == 1).Raw!.Value / 100, 15, 80);
        Assert.NotNull(r.Single(x => x.PointId == 2).Error);

        var closed = v1 with { Port = SimulatorFixture.ClosedUdpPort(), TimeoutMs = 300 };
        await Assert.ThrowsAsync<DeviceUnreachableException>(() => driver.ReadAsync(closed, [P(1, "1.3.6.1.4.1.55555.3.1.1", "gauge")], Ct));
    }

    [Fact]
    public async Task Bacnet_reads_present_values_of_CRAC_2()
    {
        using var driver = new BacnetDriver(Options.Create(new CollectionOptions()), NullLogger<BacnetDriver>.Instance);
        var target = new DeviceTarget("bacnet", "127.0.0.1", SimulatorFixture.BacnetPort, 2000, 0, BacnetDeviceInstance: 1002);
        var r = (await driver.ReadAsync(target,
            [P(1, "binary-value:1", "enum"), P(2, "analog-value:1", "real"), P(3, "analog-value:3", "real"), P(4, "analog-value:9", "real")], Ct))
            .ToDictionary(x => x.PointId);
        Assert.Equal(1, r[1].Raw);
        Assert.InRange(r[2].Raw!.Value, 17, 20);
        Assert.InRange(r[3].Raw!.Value, 40, 52);
        Assert.NotNull(r[4].Error);
        Assert.Null(BacnetDriver.Parse("analog-value"));
        Assert.Null(new BacnetDriver(Options.Create(new CollectionOptions()), NullLogger<BacnetDriver>.Instance).ValidateAddress("multi-state-value:2", "enum"));
    }
}
