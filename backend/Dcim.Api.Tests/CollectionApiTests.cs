using System.Net;
using Dcim.Api.Modules.Collection;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Dcim.Api.Tests;

[Collection(ApiCollection.Name)]
public class CollectionApiTests(DcimApiFactory factory, SimulatorFixture sim) : IClassFixture<SimulatorFixture>
{
    private readonly TestApi api = new(factory.CreateClient());
    private static CancellationToken Ct => TestApi.Ct;

    private async Task<(long Room, long Make)> SetupAsync()
    {
        var (_, room) = await api.RoomAsync();
        return (room, await api.MakeAsync());
    }

    private async Task<long> ItemWithTemplatesAsync(long room, long make, string cls, object[] templates)
    {
        var model = await api.ModelAsync(make, cls, cls == "sensor" ? "none" : "free_standing");
        await api.Put($"/api/models/{model}/point-templates", templates);
        return TestApi.Id(await api.Post("/api/items", new { name = TestApi.U(cls.ToUpperInvariant()), itemClass = cls, modelId = model, locationId = room }));
    }

    private Task<DeviceRead?> PollAsync(long deviceId) =>
        factory.Services.GetRequiredService<PollingService>().PollDeviceAsync(deviceId, Ct);

    [Theory]
    [InlineData("10.0.0.21", true)]
    [InlineData(" 10.0.0.21 ", true)]
    [InlineData("ups-1.dc.local", true)]
    [InlineData("ups_1", true)]
    [InlineData("fe80::1", true)]
    [InlineData("10.0.0.300", false)]
    [InlineData("10.0.5", false)]
    [InlineData("10.0.0.5.1", false)]
    [InlineData("010.0.0.5", false)]
    [InlineData("10.0.0.5:502", false)]
    [InlineData("http://10.0.0.5", false)]
    [InlineData("10.0.0.5/24", false)]
    [InlineData("bad host!!", false)]
    public void Address_of_a_device_must_be_able_to_exist(string host, bool valid)
    {
        var result = new DeviceWriteValidator().Validate(new DeviceWriteDto(1, "modbus", host, 502, ModbusUnitId: 1));
        Assert.Equal(valid, result.IsValid);
        if (!valid) Assert.Equal("Host", Assert.Single(result.Errors).PropertyName);
    }

    [Fact]
    public async Task Modbus_device_template_test_and_poll()
    {
        var (room, make) = await SetupAsync();
        var ups = await ItemWithTemplatesAsync(room, make, "ups", [
            new { name = "Mode", role = "ups_mode", address = "40001", dataType = "enum" },
            new { name = "Load", role = "ups_load_pct", address = "40002", dataType = "uint16", unit = "%" },
            new { name = "Frequency", role = "ups_frequency", address = "40008", dataType = "uint16", scale = 0.01, unit = "Hz" },
        ]);
        var device = await api.Post("/api/devices", new { itemId = ups, protocol = "modbus", host = "127.0.0.1", port = sim.Modbus.Port, modbusUnitId = 1, timeoutMs = 2000 });
        var id = TestApi.Id(device);
        Assert.Equal("unknown", device["commStatus"]!.GetValue<string>());

        var applied = await api.Post($"/api/devices/{id}/apply-template", new { });
        Assert.Equal(3, applied["created"]!.GetValue<int>());
        var again = await api.Post($"/api/devices/{id}/apply-template", new { });
        Assert.Equal(0, again["created"]!.GetValue<int>());
        Assert.Equal(3, again["skipped"]!.GetValue<int>());

        var test = await api.Post($"/api/devices/{id}/test", new { });
        Assert.True(test["reached"]!.GetValue<bool>());
        var hz = test["points"]!.AsArray().Single(p => p!["name"]!.GetValue<string>() == "Frequency")!;
        Assert.InRange(hz["value"]!.GetValue<double>(), 49.9, 50.1);
        // test stores nothing
        Assert.Equal("unknown", (await api.Get($"/api/devices/{id}"))["commStatus"]!.GetValue<string>());

        var read = await PollAsync(id);
        Assert.True(read!.Reached);
        Assert.Equal("online", (await api.Get($"/api/devices/{id}"))["commStatus"]!.GetValue<string>());
        var points = (await api.Get($"/api/points?deviceId={id}")).AsArray();
        Assert.All(points, p => Assert.Equal("good", p!["quality"]!.GetValue<string>()));
        var mode = points.Single(p => p!["role"]!.GetValue<string>() == "ups_mode")!;
        Assert.Equal("Online", mode["lastText"]!.GetValue<string>());
        Assert.NotNull(mode["lastTs"]);

        // stored in the row as well as the cache
        var (scope, db) = factory.NewDb();
        using (scope)
            Assert.Equal(3, await db.Points.CountAsync(p => p.DeviceConnectionId == id && p.Quality == "good" && p.LastValue != null, Ct));
    }

    [Fact]
    public async Task Snmp_community_is_encrypted_masked_in_audit_and_never_returned()
    {
        var (room, make) = await SetupAsync();
        var sensor = await ItemWithTemplatesAsync(room, make, "sensor", [
            new { name = "Temperature", role = "temperature", address = "1.3.6.1.4.1.55555.1.{n}.1", dataType = "int32", scale = 0.1, unit = "°C" },
        ]);
        var device = await api.Post("/api/devices", new { itemId = sensor, protocol = "snmp", host = "127.0.0.1", port = sim.Snmp.Port, snmpVersion = "v2c", community = "s3cret-community" });
        var id = TestApi.Id(device);
        Assert.True(device["hasCommunity"]!.GetValue<bool>());
        Assert.DoesNotContain("s3cret", device.ToJsonString());

        var (scope, db) = factory.NewDb();
        using (scope)
        {
            var stored = await db.DeviceConnections.AsNoTracking().SingleAsync(d => d.Id == id, Ct);
            Assert.NotEqual("s3cret-community", stored.Community);
            Assert.Equal("s3cret-community", scope.ServiceProvider.GetRequiredService<DeviceSecrets>().Unprotect(stored.Community));
            var audit = await db.AuditLogs.AsNoTracking().SingleAsync(a => a.EntityType == "device_connections" && a.EntityId == id.ToString() && a.Field == "community", Ct);
            Assert.Equal("***", audit.NewValue);
        }

        // {n} in the template needs the index
        await api.Problem(await api.PostRaw($"/api/devices/{id}/apply-template", new { }), HttpStatusCode.BadRequest);
        var applied = await api.Post($"/api/devices/{id}/apply-template?index=4", new { });
        Assert.Equal("1.3.6.1.4.1.55555.1.4.1", applied["points"]![0]!["address"]!.GetValue<string>());

        var test = await api.Post($"/api/devices/{id}/test", new { });
        Assert.InRange(test["points"]![0]!["value"]!.GetValue<double>(), 27, 30);

        // PUT without community keeps it; "" clears it
        var body = new { itemId = sensor, protocol = "snmp", host = "127.0.0.1", port = sim.Snmp.Port, snmpVersion = "v2c" };
        Assert.True((await api.Put($"/api/devices/{id}", body))["hasCommunity"]!.GetValue<bool>());
        Assert.False((await api.Put($"/api/devices/{id}", new { body.itemId, body.protocol, body.host, body.port, body.snmpVersion, community = "" }))["hasCommunity"]!.GetValue<bool>());
    }

    [Fact]
    public async Task Connecting_an_item_adds_the_readings_of_its_model_in_one_step()
    {
        var (room, make) = await SetupAsync();
        var sensor = await ItemWithTemplatesAsync(room, make, "sensor", [
            new { name = "Temperature", role = "temperature", address = "1.3.6.1.4.1.55555.1.{n}.1", dataType = "int32", scale = 0.1, unit = "°C" },
            new { name = "Humidity", role = "humidity", address = "1.3.6.1.4.1.55555.1.{n}.2", dataType = "int32", scale = 0.1, unit = "%" },
        ]);
        var template = await api.Get($"/api/devices/template?itemId={sensor}");
        Assert.Equal(["snmp"], template["protocols"]!.AsArray().Select(p => p!.GetValue<string>()));
        Assert.True(template["needsIndex"]!.GetValue<bool>());
        Assert.Equal(["Temperature", "Humidity"], template["readings"]!.AsArray().Select(p => p!.GetValue<string>()));

        // without the number nothing is saved
        var snmp = new { itemId = sensor, protocol = "snmp", host = "127.0.0.1", port = sim.Snmp.Port, snmpVersion = "v2c", community = "public", timeoutMs = 2000 };
        var p = await api.Problem(await api.PostRaw("/api/devices?applyTemplate=true", snmp), HttpStatusCode.BadRequest);
        Assert.NotNull(p["errors"]!["index"]);
        Assert.Empty((await api.Get($"/api/devices?itemId={sensor}")).AsArray());

        var device = await api.Post("/api/devices?applyTemplate=true&index=4", snmp);
        Assert.Equal(2, device["pointCount"]!.GetValue<int>());
        var test = await api.Post($"/api/devices/{TestApi.Id(device)}/test", new { });
        Assert.All(test["points"]!.AsArray(), r => Assert.Null(r!["error"]));

        // a protocol the addresses are not written for, and an item whose model has no readings: connected without readings
        var modbus = await api.Post("/api/devices?applyTemplate=true", new { itemId = sensor, protocol = "modbus", host = "127.0.0.1", port = 502, modbusUnitId = 1 });
        Assert.Equal(0, modbus["pointCount"]!.GetValue<int>());
        var server = await ItemWithTemplatesAsync(room, make, "ups", []);
        Assert.Empty((await api.Get($"/api/devices/template?itemId={server}"))["protocols"]!.AsArray());
        Assert.Equal(0, (await api.Post("/api/devices?applyTemplate=true", new { itemId = server, protocol = "modbus", host = "127.0.0.1", port = 502, modbusUnitId = 1 }))["pointCount"]!.GetValue<int>());
    }

    [Fact]
    public async Task A_rack_lists_the_devices_and_readings_of_what_is_in_it()
    {
        var (room, make) = await SetupAsync();
        var rackModel = await api.ModelAsync(make, "cabinet", "free_standing");
        var rack = TestApi.Id(await api.Post("/api/items", new { name = TestApi.U("RACK"), itemClass = "cabinet", modelId = rackModel, locationId = room, cabinet = new { totalU = 42 } }));
        var model = await api.ModelAsync(make, "sensor", "none");
        await api.Put($"/api/models/{model}/point-templates", new object[] { new { name = "Temperature", role = "temperature", address = "1.3.6.1.4.1.55555.1.4.1", dataType = "int32", scale = 0.1, unit = "°C" } });
        async Task<long> Sensor(long? cabinetId) => TestApi.Id(await api.Post("/api/items", new { name = TestApi.U("TH"), itemClass = "sensor", modelId = model, locationId = room, cabinetId, sensorPosition = cabinetId is null ? "room" : "front_mid" }));
        var inside = await Sensor(rack);
        foreach (var item in new[] { inside, await Sensor(null) })
            await api.Post("/api/devices?applyTemplate=true", new { itemId = item, protocol = "snmp", host = "127.0.0.1", port = sim.Snmp.Port, snmpVersion = "v2c", community = "public" });

        Assert.Equal(inside, Assert.Single((await api.Get($"/api/devices?cabinetId={rack}")).AsArray())!["itemId"]!.GetValue<long>());
        Assert.Equal(inside, Assert.Single((await api.Get($"/api/points?cabinetId={rack}")).AsArray())!["itemId"]!.GetValue<long>());
    }

    [Fact]
    public async Task Validation_rejects_missing_unit_and_bad_addresses()
    {
        var (room, make) = await SetupAsync();
        var crac = await ItemWithTemplatesAsync(room, make, "crac", []);
        var p = await api.Problem(await api.PostRaw("/api/devices", new { itemId = crac, protocol = "modbus", host = "127.0.0.1", port = 502 }), HttpStatusCode.BadRequest);
        Assert.NotNull(p["errors"]!["modbusUnitId"]);
        await api.Problem(await api.PostRaw("/api/devices", new { itemId = crac, protocol = "snmp", host = "127.0.0.1", port = 161 }), HttpStatusCode.BadRequest);
        await api.Problem(await api.PostRaw("/api/devices", new { itemId = 999999, protocol = "bacnet", host = "127.0.0.1", port = 47808, bacnetDeviceInstance = 1 }), HttpStatusCode.BadRequest);

        var dev = TestApi.Id(await api.Post("/api/devices", new { itemId = crac, protocol = "modbus", host = "127.0.0.1", port = 502, modbusUnitId = 4 }));
        var bad = await api.Problem(await api.PostRaw("/api/points", new { deviceConnectionId = dev, name = "Supply", role = "crac_supply_temp", address = "1.3.6.1", dataType = "int16" }), HttpStatusCode.BadRequest);
        Assert.NotNull(bad["errors"]!["address"]);
        await api.Problem(await api.PostRaw("/api/points", new { deviceConnectionId = dev, name = "Supply", role = "crac_supply_temp", address = "40002", dataType = "gauge" }), HttpStatusCode.BadRequest);

        var ok = await api.Post("/api/points", new { deviceConnectionId = dev, name = "Supply", role = "crac_supply_temp", address = "40002", dataType = "int16", scale = 0.1, unit = "°C" });
        Assert.Equal(crac, ok["itemId"]!.GetValue<long>());
        await api.Problem(await api.PostRaw("/api/points", new { deviceConnectionId = dev, name = "Dup", role = "other", address = "40002", dataType = "int16" }), HttpStatusCode.Conflict);

        // protocol cannot change while points exist
        await api.Problem(await api.PutRaw($"/api/devices/{dev}", new { itemId = crac, protocol = "bacnet", host = "127.0.0.1", port = 47808, bacnetDeviceInstance = 5 }), HttpStatusCode.Conflict);
    }

    [Fact]
    public async Task Device_goes_offline_after_three_failed_polls_and_points_turn_stale()
    {
        var (room, make) = await SetupAsync();
        var crac = await ItemWithTemplatesAsync(room, make, "crac", [new { name = "Status", role = "crac_status", address = "40001", dataType = "enum" }]);
        var id = TestApi.Id(await api.Post("/api/devices", new { itemId = crac, protocol = "modbus", host = "127.0.0.1", port = sim.Modbus.Port, modbusUnitId = 4, timeoutMs = 500, retries = 0 }));
        await api.Post($"/api/devices/{id}/apply-template", new { });
        Assert.True((await PollAsync(id))!.Reached);

        await api.Put($"/api/devices/{id}", new { itemId = crac, protocol = "modbus", host = "127.0.0.1", port = SimulatorFixture.ClosedTcpPort(), modbusUnitId = 4, timeoutMs = 500, retries = 0 });
        for (var i = 1; i <= 3; i++)
        {
            var read = await PollAsync(id);
            Assert.False(read!.Reached);
            var status = (await api.Get($"/api/devices/{id}"))["commStatus"]!.GetValue<string>();
            Assert.Equal(i < 3 ? "online" : "offline", status);
        }
        var point = (await api.Get($"/api/points?deviceId={id}")).AsArray().Single()!;
        Assert.Equal("stale", point["quality"]!.GetValue<string>());
        Assert.Equal(1, point["lastValue"]!.GetValue<double>());   // last good value is kept
        Assert.NotNull((await api.Get($"/api/devices/{id}"))["lastError"]);

        await api.Problem(await api.PostRaw("/api/devices/999999/test", new { }), HttpStatusCode.NotFound);
        Assert.Equal(HttpStatusCode.NoContent, (await api.Http.DeleteAsync($"/api/devices/{id}", Ct)).StatusCode);
        Assert.Empty((await api.Get($"/api/points?deviceId={id}")).AsArray());
    }
}
