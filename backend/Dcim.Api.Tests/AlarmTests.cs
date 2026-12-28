using System.Net;
using System.Net.Http.Json;
using System.Net.Sockets;
using System.Text;
using System.Text.Json.Nodes;
using Dcim.Api.Modules.Alarms;
using Dcim.Api.Modules.Collection;
using Dcim.Api.Modules.Telemetry;
using Microsoft.Extensions.DependencyInjection;

namespace Dcim.Api.Tests;

public class AlarmRuleLogicTests
{
    [Theory]
    [InlineData("above", 28.1, 27, true)]
    [InlineData("above", 27, 27, false)]
    [InlineData("below", 24, 30, true)]
    [InlineData("equals", 2.0000001, 2, true)]
    [InlineData("equals", 1, 2, false)]
    [InlineData("not_equals", 1, 2, true)]
    [InlineData("not_equals", 2, 2, false)]
    public void Conditions(string condition, double value, double threshold, bool breaks) =>
        Assert.Equal(breaks, AlarmConditions.Breaks(condition, value, threshold));

    [Fact]
    public void Default_rules_follow_the_template_and_the_role()
    {
        var temp = DefaultRules.For(new() { Id = 1, Role = "temperature" }, new() { DefaultHigh = 27, DefaultSeverity = "warning" });
        Assert.Equal([("above", 27.0, "warning"), ("above", 32.0, "critical")], temp.Select(r => (r.Condition, r.Threshold, r.Severity)));
        var rear = DefaultRules.For(new() { Id = 1, Role = "temperature" }, new() { DefaultHigh = 27, DefaultSeverity = "warning" }, SensorPlace.RackRear);
        Assert.Equal(2, DefaultRules.For(new() { Id = 1, Role = "temperature" }, null, SensorPlace.Outdoors).Count);
        Assert.Empty(DefaultRules.For(new() { Id = 1, Role = "humidity" }, new() { DefaultLow = 20, DefaultHigh = 60 }, SensorPlace.Outdoors));
        Assert.Equal([("above", 40.0, "warning"), ("above", 45.0, "critical")], rear.Select(r => (r.Condition, r.Threshold, r.Severity)));
        var mode = Assert.Single(DefaultRules.For(new() { Id = 2, Role = "ups_mode" }, null));
        Assert.Equal(("equals", 2.0, "critical", "On battery"), (mode.Condition, mode.Threshold, mode.Severity, mode.Message));
        var gen = Assert.Single(DefaultRules.For(new() { Id = 3, Role = "gen_mode" }, null));
        Assert.Equal(("not_equals", 2.0, "warning"), (gen.Condition, gen.Threshold, gen.Severity));
        var fuel = Assert.Single(DefaultRules.For(new() { Id = 4, Role = "gen_fuel_pct" }, new() { DefaultLow = 30, DefaultSeverity = "warning" }));
        Assert.Equal(("below", 30.0, "warning"), (fuel.Condition, fuel.Threshold, fuel.Severity));
        var flag = Assert.Single(DefaultRules.For(new() { Id = 5, Role = "gen_alarm" }, new() { DefaultHigh = 0.5, DefaultSeverity = "critical" }));
        Assert.Equal(("above", "critical", "Alarm"), (flag.Condition, flag.Severity, flag.Message));
        Assert.Empty(DefaultRules.For(new() { Id = 6, Role = "ups_frequency" }, null));
        Assert.All(temp, r => Assert.Equal(60, r.DelayS));
    }
}

[Collection(ApiCollection.Name)]
public class AlarmTests(DcimApiFactory factory, SimulatorFixture sim) : IClassFixture<SimulatorFixture>
{
    private readonly TestApi api = new(factory.CreateClient());
    private static CancellationToken Ct => TestApi.Ct;

    private Task<DeviceRead?> PollAsync(long deviceId) => factory.Services.GetRequiredService<PollingService>().PollDeviceAsync(deviceId, Ct);

    private async Task<(long Room, long Item, long Device)> UpsAsync()
    {
        var (_, room) = await api.RoomAsync();
        var model = await api.ModelAsync(await api.MakeAsync(), "ups", "free_standing");
        await api.Put($"/api/models/{model}/point-templates", new object[]
        {
            new { name = "Mode", role = "ups_mode", address = "40001", dataType = "enum" },
            new { name = "Load", role = "ups_load_pct", address = "40002", dataType = "uint16", unit = "%", defaultHigh = 80, defaultSeverity = "warning" },
            new { name = "Battery charge", role = "ups_battery_pct", address = "40003", dataType = "uint16", unit = "%", defaultLow = 50, defaultSeverity = "critical" },
        });
        var item = TestApi.Id(await api.Post("/api/items", new { name = TestApi.U("UPS"), itemClass = "ups", modelId = model, locationId = room }));
        var device = TestApi.Id(await api.Post("/api/devices", new { itemId = item, protocol = "modbus", host = "127.0.0.1", port = sim.Modbus.Port, modbusUnitId = 1, timeoutMs = 2000 }));
        await api.Post($"/api/devices/{device}/apply-template", new { });
        return (room, item, device);
    }

    private async Task<JsonArray> RulesAsync(long item) => (await api.Get($"/api/alarm-rules?itemId={item}")).AsArray();

    private async Task NoDelayAsync(JsonNode rule) =>
        await api.Put($"/api/alarm-rules/{rule["id"]}", new
        {
            pointId = rule["pointId"]!.GetValue<long>(), condition = rule["condition"]!.GetValue<string>(), threshold = rule["threshold"]!.GetValue<double>(),
            delayS = 0, severity = rule["severity"]!.GetValue<string>(), message = rule["message"]?.GetValue<string>(), enabled = true,
        });

    private async Task<JsonArray> ActiveAsync(long room) => (await api.Get($"/api/alarms/active?locationId={room}")).AsArray();

    [Fact]
    public async Task Ups_on_battery_raises_a_critical_alarm_ack_records_time_and_it_clears()
    {
        var (room, item, device) = await UpsAsync();
        var rules = await RulesAsync(item);
        // apply-template made the default rules: UPS on battery, load above 80, battery below 50
        Assert.Equal(["Battery charge below 50 critical", "Load above 80 warning", "Mode equals 2 critical"],
            rules.Select(r => $"{r!["pointName"]} {r["condition"]} {r["threshold"]} {r["severity"]}").Order());
        Assert.Equal("On battery", rules.Single(r => r!["pointName"]!.GetValue<string>() == "Mode")!["thresholdText"]!.GetValue<string>());
        Assert.All(rules, r => Assert.Equal(60, r!["delayS"]!.GetValue<int>()));

        try
        {
            sim.World.OutageOverride = true;
            await PollAsync(device);
            Assert.Empty(await ActiveAsync(room));                       // still inside the 60 s delay

            foreach (var r in rules) await NoDelayAsync(r!);
            await PollAsync(device);
            var alarm = Assert.Single(await ActiveAsync(room))!;
            Assert.Equal("critical", alarm["severity"]!.GetValue<string>());
            Assert.Equal("threshold", alarm["kind"]!.GetValue<string>());
            Assert.EndsWith("Mode: On battery", alarm["message"]!.GetValue<string>());
            Assert.Equal(item, alarm["itemId"]!.GetValue<long>());
            Assert.Null(alarm["acknowledgedAt"]);

            await PollAsync(device);                                    // one active alarm per rule
            Assert.Single(await ActiveAsync(room));
            var counts = await api.Get($"/api/alarms/counts?locationId={room}");
            Assert.Equal((1, 1, 1), (counts["active"]!.GetValue<int>(), counts["critical"]!.GetValue<int>(), counts["unacknowledged"]!.GetValue<int>()));
            var rule = (await RulesAsync(item)).Single(r => r!["pointName"]!.GetValue<string>() == "Mode")!;
            Assert.True(rule["active"]!.GetValue<bool>());

            var before = DateTime.UtcNow.AddSeconds(-5);
            var acked = await api.Post($"/api/alarms/{alarm["id"]}/ack", new { comment = "  Utility feed down, generator running  " });
            Assert.Equal("admin", acked["acknowledgedBy"]!.GetValue<string>());
            Assert.InRange(acked["acknowledgedAt"]!.GetValue<DateTime>().ToUniversalTime(), before, DateTime.UtcNow.AddSeconds(5));
            Assert.Equal("Utility feed down, generator running", acked["comment"]!.GetValue<string>());
            await api.Problem(await api.PostRaw($"/api/alarms/{alarm["id"]}/ack", new { }), HttpStatusCode.Conflict);
            var audit = (await api.Get($"/api/audit?entityType=alarms&entityId={alarm["id"]}"))["items"]!.AsArray();
            Assert.Contains(audit, a => a!["field"]?.GetValue<string>() == "acknowledged_by" && a["newValue"]?.GetValue<string>() == "admin");
        }
        finally { sim.World.OutageOverride = false; }

        await PollAsync(device);
        Assert.Empty(await ActiveAsync(room));
        var history = await api.Get($"/api/alarms/history?locationId={room}");
        var cleared = Assert.Single(history["rows"]!.AsArray())!;
        Assert.Equal("cleared", cleared["state"]!.GetValue<string>());
        Assert.NotNull(cleared["clearedAt"]);
        Assert.Equal("admin", cleared["acknowledgedBy"]!.GetValue<string>());     // ack stays on the cleared alarm
        Assert.Equal(0, (await api.Get($"/api/alarms/counts?locationId={room}"))["active"]!.GetValue<int>());
    }

    [Fact]
    public async Task Changing_a_rule_clears_its_alarm_and_the_evaluator_raises_it_again_while_broken()
    {
        var (room, item, device) = await UpsAsync();
        var load = (await RulesAsync(item)).Single(r => r!["pointName"]!.GetValue<string>() == "Load")!;
        var body = new { pointId = load["pointId"]!.GetValue<long>(), condition = "above", threshold = 1.0, delayS = 0, severity = "warning", message = (string?)null, enabled = true };
        await api.Put($"/api/alarm-rules/{load["id"]}", body);
        await PollAsync(device);
        var raised = Assert.Single(await ActiveAsync(room))!;
        Assert.Matches(@"Load \d+ % above 1 %$", raised["message"]!.GetValue<string>());

        await api.Put($"/api/alarm-rules/{load["id"]}", body with { severity = "critical" });
        Assert.Empty(await ActiveAsync(room));
        await PollAsync(device);
        Assert.Equal("critical", Assert.Single(await ActiveAsync(room))!["severity"]!.GetValue<string>());

        await api.Put($"/api/alarm-rules/{load["id"]}", body with { enabled = false });
        await PollAsync(device);
        Assert.Empty(await ActiveAsync(room));

        var bad = await api.Problem(await api.PutRaw($"/api/alarm-rules/{load["id"]}", body with { condition = "between", delayS = -1 }), HttpStatusCode.BadRequest);
        Assert.NotNull(bad["errors"]!["condition"]);
        Assert.NotNull(bad["errors"]!["delayS"]);
        var del = await api.Http.DeleteAsync($"/api/alarm-rules/{load["id"]}", Ct);
        Assert.Equal(HttpStatusCode.NoContent, del.StatusCode);
        Assert.Equal(2, (await RulesAsync(item)).Count);

        Assert.Equal(1, (await api.Post($"/api/alarm-rules/defaults?deviceId={device}", new { }))["created"]!.GetValue<int>());   // Load again
        Assert.Equal(0, (await api.Post($"/api/alarm-rules/defaults?deviceId={device}", new { }))["created"]!.GetValue<int>());
    }

    [Fact]
    public async Task Many_rules_change_and_go_together()
    {
        var (room, item, device) = await UpsAsync();
        var (_, other, _) = await UpsAsync();
        async Task<JsonNode[]> Loads() => [.. (await RulesAsync(item)).Concat(await RulesAsync(other)).Where(r => r!["pointName"]!.GetValue<string>() == "Load").Select(r => r!)];
        long[] Ids(IEnumerable<JsonNode?> rules) => [.. rules.Select(r => r!["id"]!.GetValue<long>())];
        async Task<JsonNode> Change(object body) => JsonNode.Parse(await (await api.Http.PatchAsJsonAsync("/api/alarm-rules/bulk", body, Ct)).EnsureSuccessStatusCode().Content.ReadAsStringAsync(Ct))!;
        var loads = await Loads();
        Assert.All(loads, r => Assert.Equal("ups", r["itemClass"]!.GetValue<string>()));

        // one reading: threshold and all; what is left out stays
        Assert.Equal(2, (await Change(new { ids = Ids(loads), threshold = 1.0, delayS = 0, message = " High load " }))["changed"]!.GetValue<int>());
        Assert.All(await Loads(), r => Assert.Equal(("above", 1.0, 0, "warning", "High load"),
            (r["condition"]!.GetValue<string>(), r["threshold"]!.GetValue<double>(), r["delayS"]!.GetValue<int>(), r["severity"]!.GetValue<string>(), r["message"]!.GetValue<string>())));
        await PollAsync(device);
        Assert.Single(await ActiveAsync(room));

        // different readings: no threshold, but a severity; a rule that is critical already keeps its state
        var mine = await RulesAsync(item);
        var refused = await api.Problem(await api.Http.PatchAsJsonAsync("/api/alarm-rules/bulk", new { ids = Ids(mine), threshold = 5.0 }, Ct), HttpStatusCode.BadRequest);
        Assert.NotNull(refused["errors"]!["threshold"]);
        Assert.Single(await ActiveAsync(room));
        Assert.Equal(1, (await Change(new { ids = Ids(mine), severity = "critical" }))["changed"]!.GetValue<int>());
        Assert.Empty(await ActiveAsync(room));                          // the changed rule starts again
        await PollAsync(device);
        Assert.Single(await ActiveAsync(room));
        Assert.Equal(0, (await Change(new { ids = Ids(mine), severity = "critical" }))["changed"]!.GetValue<int>());
        Assert.Single(await ActiveAsync(room));

        // an empty message is removed; nothing to change, an unknown rule and a wrong value are refused
        await Change(new { ids = Ids(loads), message = "" });
        Assert.All(await Loads(), r => Assert.Null(r["message"]));
        foreach (var body in new object[] { new { ids = Ids(loads) }, new { ids = new[] { 999_999_999L }, delayS = 1 }, new { ids = Array.Empty<long>(), delayS = 1 }, new { ids = Ids(loads), delayS = -1 } })
            Assert.Equal(HttpStatusCode.BadRequest, (await api.Http.PatchAsJsonAsync("/api/alarm-rules/bulk", body, Ct)).StatusCode);

        // delete: the alarm goes with the rule, one that is gone already does not matter
        Assert.Equal(3, (await api.Post("/api/alarm-rules/bulk-delete", new { ids = Ids(mine).Append(999_999_999L) }))["changed"]!.GetValue<int>());
        Assert.Empty(await RulesAsync(item));
        Assert.Empty(await ActiveAsync(room));
        Assert.Equal(3, (await RulesAsync(other)).Count);

        var editor = new TestApi(factory.ClientAs("editor"));
        Assert.Equal(HttpStatusCode.Forbidden, (await editor.PostRaw("/api/alarm-rules/bulk-delete", new { ids = Ids(loads) })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await editor.Http.PatchAsJsonAsync("/api/alarm-rules/bulk", new { ids = Ids(loads), delayS = 5 }, Ct)).StatusCode);
    }

    [Fact]
    public async Task Comm_loss_raises_one_alarm_per_device_and_the_next_good_poll_clears_it()
    {
        var (room, item, device) = await UpsAsync();
        var put = new { itemId = item, protocol = "modbus", host = "127.0.0.1", port = SimulatorFixture.ClosedTcpPort(), modbusUnitId = 1, timeoutMs = 300, retries = 0 };
        await api.Put($"/api/devices/{device}", put);
        for (var i = 0; i < 4; i++) await PollAsync(device);
        var alarm = Assert.Single(await ActiveAsync(room))!;
        Assert.Equal("comm_loss", alarm["kind"]!.GetValue<string>());
        Assert.Equal(AlarmEngine.CommLossSeverity, alarm["severity"]!.GetValue<string>());
        Assert.Equal(device, alarm["deviceId"]!.GetValue<long>());
        Assert.Contains("no response from 127.0.0.1", alarm["message"]!.GetValue<string>());

        var scene = await api.Get($"/api/dashboard/alarms?locationId={room}");
        Assert.Equal(1, scene["counts"]!["active"]!.GetValue<int>());

        await api.Put($"/api/devices/{device}", put with { port = sim.Modbus.Port, timeoutMs = 2000 });
        await PollAsync(device);
        Assert.Empty(await ActiveAsync(room));
        Assert.Equal("cleared", (await api.Get($"/api/alarms/{alarm["id"]}"))["state"]!.GetValue<string>());
    }

    [Fact]
    public async Task Hot_inlet_raises_a_temperature_warning_found_by_history_filters_and_the_csv()
    {
        var (_, room) = await api.RoomAsync();
        var model = await api.ModelAsync(await api.MakeAsync(), "sensor", "none");
        await api.Put($"/api/models/{model}/point-templates", new object[]
        {
            new { name = "Temperature", role = "temperature", address = "1.3.6.1.4.1.55555.1.{n}.1", dataType = "int32", scale = 0.1, unit = "°C", defaultHigh = 27, defaultSeverity = "warning" },
        });
        var name = TestApi.U("A04-TH");
        var item = TestApi.Id(await api.Post("/api/items", new { name, itemClass = "sensor", modelId = model, locationId = room }));
        var device = TestApi.Id(await api.Post("/api/devices", new { itemId = item, protocol = "snmp", host = "127.0.0.1", port = sim.Snmp.Port, snmpVersion = "v2c", community = "public", timeoutMs = 2000 }));
        await api.Post($"/api/devices/{device}/apply-template?index=4", new { });          // rack 4 = hot spot A04
        var rules = await RulesAsync(item);
        Assert.Equal(["above 27 warning", "above 32 critical"], rules.Select(r => $"{r!["condition"]} {r["threshold"]} {r["severity"]}"));
        foreach (var r in rules) await NoDelayAsync(r!);
        await PollAsync(device);

        var alarm = Assert.Single(await ActiveAsync(room))!;
        Assert.Equal("warning", alarm["severity"]!.GetValue<string>());
        Assert.Matches($@"^{name} Temperature 2[7-9](\.\d+)? °C above 27 °C$", alarm["message"]!.GetValue<string>());
        Assert.Equal("°C", alarm["unit"]!.GetValue<string>());

        async Task<int> Count(string q) => (await api.Get($"/api/alarms/history?locationId={room}&{q}"))["total"]!.GetValue<int>();
        Assert.Equal(1, await Count("severity=warning&kind=threshold&state=active"));
        Assert.Equal(0, await Count("severity=critical"));
        Assert.Equal(0, await Count("kind=comm_loss"));
        Assert.Equal(1, await Count($"search={name.ToLowerInvariant()}"));
        Assert.Equal(1, await Count("state=unacknowledged"));
        Assert.Equal(0, await Count($"from={DateTime.UtcNow.AddMinutes(5):O}"));
        await api.Problem(await api.Http.GetAsync($"/api/alarms/history?severity=major", Ct), HttpStatusCode.BadRequest);
        await api.Problem(await api.Http.GetAsync($"/api/alarms/active?locationId=999999", Ct), HttpStatusCode.NotFound);

        var csv = await api.Http.GetAsync($"/api/reports/alarms.csv?locationId={room}", Ct);
        Assert.Equal(HttpStatusCode.OK, csv.StatusCode);
        Assert.Equal("text/csv", csv.Content.Headers.ContentType!.MediaType);
        Assert.StartsWith("dcim-alarms-", csv.Content.Headers.ContentDisposition!.FileName!.Trim('"'));
        var lines = (await csv.Content.ReadAsStringAsync(Ct)).Trim().Split('\n');
        Assert.StartsWith("Id,Raised (UTC),Cleared (UTC),Severity,Kind,State,Item,Location", lines[0].TrimStart('\uFEFF'));
        Assert.Equal(2, lines.Length);
        Assert.Contains($",warning,threshold,active,{name},", lines[1]);
    }

    /// <summary>A minimal SMTP server: answers every command and records each message.</summary>
    private sealed class SmtpSink : IAsyncDisposable
    {
        private readonly TcpListener _listener = new(IPAddress.Loopback, 0);
        private readonly CancellationTokenSource _stop = new();
        private readonly Task _loop;
        public List<string> Messages { get; } = [];
        public int Port { get; }

        public SmtpSink()
        {
            _listener.Start();
            Port = ((IPEndPoint)_listener.LocalEndpoint).Port;
            _loop = Task.Run(LoopAsync);
        }

        private async Task LoopAsync()
        {
            while (!_stop.IsCancellationRequested)
            {
                TcpClient client;
                try { client = await _listener.AcceptTcpClientAsync(_stop.Token); } catch { return; }
                using (client)
                {
                    var stream = client.GetStream();
                    var reader = new StreamReader(stream, Encoding.ASCII);
                    var writer = new StreamWriter(stream, Encoding.ASCII) { NewLine = "\r\n", AutoFlush = true };
                    await writer.WriteLineAsync("220 sink ESMTP");
                    string? line;
                    while ((line = await reader.ReadLineAsync()) is not null)
                    {
                        var cmd = line.ToUpperInvariant();
                        if (cmd.StartsWith("EHLO")) await writer.WriteAsync("250-sink\r\n250 8BITMIME\r\n");
                        else if (cmd.StartsWith("DATA"))
                        {
                            await writer.WriteLineAsync("354 End data with <CR><LF>.<CR><LF>");
                            var body = new StringBuilder();
                            while ((line = await reader.ReadLineAsync()) is not null && line != ".") body.AppendLine(line);
                            lock (Messages) Messages.Add(body.ToString());
                            await writer.WriteLineAsync($"250 2.0.0 Ok: queued as SINK{Messages.Count}");
                        }
                        else if (cmd.StartsWith("QUIT")) { await writer.WriteLineAsync("221 Bye"); break; }
                        else await writer.WriteLineAsync("250 Ok");
                    }
                }
            }
        }

        public async ValueTask DisposeAsync()
        {
            await _stop.CancelAsync();
            _listener.Stop();
            try { await _loop; } catch { }
        }
    }

    [Fact]
    public async Task Notification_test_reports_the_smtp_answer_and_raised_alarms_mail_the_recipients()
    {
        var test = await api.Post("/api/notifications/test", new { email = "ops@example.com" });
        var unset = Assert.Single(test["results"]!.AsArray())!;
        Assert.False(unset["ok"]!.GetValue<bool>());
        Assert.StartsWith("SMTP is not configured", unset["response"]!.GetValue<string>());
        var sms = Assert.Single((await api.Post("/api/notifications/test", new { mobile = "+60 12 345 6789" }))["results"]!.AsArray())!;
        Assert.StartsWith("SMS is not configured", sms["response"]!.GetValue<string>());
        await api.Problem(await api.PostRaw("/api/notifications/test", new { }), HttpStatusCode.BadRequest);

        await using var sink = new SmtpSink();
        try
        {
            await api.Put("/api/settings", new Dictionary<string, string?>
            {
                ["email_enabled"] = "true", ["smtp_host"] = "127.0.0.1", ["smtp_port"] = sink.Port.ToString(), ["smtp_security"] = "none",
                ["smtp_from"] = "dcim@example.com", ["smtp_username"] = null, ["smtp_password"] = null,
            });
            var sent = Assert.Single((await api.Post("/api/notifications/test", new { email = "ops@example.com" }))["results"]!.AsArray())!;
            Assert.True(sent["ok"]!.GetValue<bool>());
            Assert.Contains("Ok: queued as SINK1", sent["response"]!.GetValue<string>());
            Assert.True(sink.Messages.Count == 1 && sink.Messages[0].Contains("Subject: [DCIM] Test email"), string.Join("\n---\n", sink.Messages));

            var bad = await api.Problem(await api.PostRaw("/api/notification-recipients", new { name = "", email = "nope", emailEnabled = true, smsEnabled = true, minSeverity = "major" }), HttpStatusCode.BadRequest);
            Assert.NotNull(bad["errors"]!["name"]);
            Assert.NotNull(bad["errors"]!["email"]);
            Assert.NotNull(bad["errors"]!["mobile"]);
            Assert.NotNull(bad["errors"]!["minSeverity"]);
            var recipient = await api.Post("/api/notification-recipients", new { name = "NOC", email = "noc@example.com", emailEnabled = true, smsEnabled = false, minSeverity = "critical" });

            var (_, item, device) = await UpsAsync();
            foreach (var r in await RulesAsync(item)) await NoDelayAsync(r!);
            sim.World.OutageOverride = true;
            await PollAsync(device);
            for (var i = 0; i < 50 && sink.Messages.Count < 2; i++) await Task.Delay(100, Ct);
            Assert.True(sink.Messages.Count >= 2, "the raised alarm was not mailed");
            Assert.Contains("Subject: [DCIM] CRITICAL raised:", sink.Messages[1]);
            Assert.Contains("Mode: On battery", sink.Messages[1]);

            await api.Http.DeleteAsync($"/api/notification-recipients/{recipient["id"]}", Ct);
            Assert.DoesNotContain((await api.Get("/api/notification-recipients")).AsArray(), r => r!["id"]!.GetValue<long>() == TestApi.Id(recipient));
        }
        finally
        {
            sim.World.OutageOverride = false;
            await api.Put("/api/settings", new Dictionary<string, string?> { ["email_enabled"] = "false", ["smtp_host"] = null, ["smtp_port"] = null, ["smtp_security"] = null, ["smtp_from"] = null });
        }
    }
}
