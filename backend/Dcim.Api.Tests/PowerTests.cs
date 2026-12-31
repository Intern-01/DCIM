using System.Net;
using System.Text.Json.Nodes;

namespace Dcim.Api.Tests;

[Collection(ApiCollection.Name)]
public class PowerTests(DcimApiFactory factory)
{
    private readonly TestApi api = new(factory.CreateClient());

    /// <summary>GEN → UPS1 → FPDU1 → PDU-A → SRV (feed A) and GEN → UPS2 → FPDU2 → PDU-B → SRV (feed B), in a new room.</summary>
    private sealed record Chain(long Room, long Cabinet, long Gen, long Ups1, long Ups2, long Fpdu1, long Fpdu2, long PduA, long PduB, long Server,
        Dictionary<long, JsonArray> Ports, Dictionary<string, long> Links);

    private async Task<long> PortedModelAsync(long make, string cls, string mounting, int inlets, int outlets, int? ru = null)
    {
        var model = cls == "server" ? await api.ServerModelAsync(make, ru ?? 1) : await api.ModelAsync(make, cls, mounting, ru);
        var ports = Enumerable.Range(1, inlets).Select(i => (object)new { name = $"In {i}", portIndex = i, kind = "inlet" })
            .Concat(Enumerable.Range(1, outlets).Select(i => (object)new { name = $"Out {i}", portIndex = i, kind = "outlet" })).ToArray();
        await api.Put($"/api/models/{model}/power-port-templates", ports);
        return model;
    }

    private async Task<long> FloorItemAsync(long room, long model, string cls, string name) =>
        TestApi.Id(await api.Post("/api/items", new { name = TestApi.U(name), itemClass = cls, modelId = model, locationId = room }));

    private async Task<JsonArray> PortsOf(long item) => (await api.Get($"/api/items/{item}"))["powerPorts"]!.AsArray();

    private static long Port(JsonArray ports, string kind, int index) =>
        ports.Single(p => p!["kind"]!.GetValue<string>() == kind && p["portIndex"]!.GetValue<int>() == index)!["id"]!.GetValue<long>();

    private Task<HttpResponseMessage> LinkRaw(long source, long? sourcePort, long load, long? loadPort, string feed = "A") =>
        api.PostRaw("/api/power/links", new { sourceItemId = source, sourcePortId = sourcePort, loadItemId = load, loadPortId = loadPort, feed });

    private async Task<Chain> ChainAsync()
    {
        var (_, room) = await api.RoomAsync();
        var make = await api.MakeAsync();
        var genM = await PortedModelAsync(make, "generator", "free_standing", 0, 2);
        var upsM = await PortedModelAsync(make, "ups", "free_standing", 1, 2);
        var fpduM = await PortedModelAsync(make, "floor_pdu", "free_standing", 1, 4);
        var rpduM = await PortedModelAsync(make, "rack_pdu", "zero_u", 1, 4);
        var srvM = await PortedModelAsync(make, "server", "rackable", 2, 0, 1);
        var cab = await api.CabinetAsync(room, await api.CabinetModelAsync(make));

        var gen = await FloorItemAsync(room, genM, "generator", "GEN");
        var ups1 = await FloorItemAsync(room, upsM, "ups", "UPS1");
        var ups2 = await FloorItemAsync(room, upsM, "ups", "UPS2");
        var fpdu1 = await FloorItemAsync(room, fpduM, "floor_pdu", "FPDU1");
        var fpdu2 = await FloorItemAsync(room, fpduM, "floor_pdu", "FPDU2");
        var pduA = await api.MountAsync(rpduM, cab, null, cls: "rack_pdu");
        var pduB = await api.MountAsync(rpduM, cab, null, cls: "rack_pdu");
        var srv = await api.MountAsync(srvM, cab, 10);

        var ports = new Dictionary<long, JsonArray>();
        foreach (var id in new[] { gen, ups1, ups2, fpdu1, fpdu2, pduA, pduB, srv }) ports[id] = await PortsOf(id);

        var links = new Dictionary<string, long>();
        async Task Link(string key, long s, int so, long l, int li, string feed) =>
            links[key] = TestApi.Id(await api.Ok(await LinkRaw(s, Port(ports[s], "outlet", so), l, Port(ports[l], "inlet", li), feed)));
        await Link("gen-ups1", gen, 1, ups1, 1, "A");
        await Link("gen-ups2", gen, 2, ups2, 1, "B");
        await Link("ups1-fpdu1", ups1, 1, fpdu1, 1, "A");
        await Link("ups2-fpdu2", ups2, 1, fpdu2, 1, "B");
        await Link("fpdu1-pdua", fpdu1, 1, pduA, 1, "A");
        await Link("fpdu2-pdub", fpdu2, 1, pduB, 1, "B");
        await Link("pdua-srv", pduA, 1, srv, 1, "A");
        await Link("pdub-srv", pduB, 1, srv, 2, "B");
        return new Chain(room, cab, gen, ups1, ups2, fpdu1, fpdu2, pduA, pduB, srv, ports, links);
    }

    private static string Detail(JsonNode p) => p["detail"]?.GetValue<string>() ?? p["errors"]!.ToJsonString();

    [Fact]
    public async Task Links_reject_self_links_bad_sources_foreign_ports_and_ports_in_use()
    {
        var c = await ChainAsync();
        Assert.Contains("cannot feed itself", Detail(await api.Problem(await LinkRaw(c.Fpdu1, null, c.Fpdu1, null), HttpStatusCode.BadRequest)));
        // a server is not a source
        Assert.Contains("generator, UPS, floor PDU or rack PDU", Detail(await api.Problem(await LinkRaw(c.Server, null, c.PduA, null), HttpStatusCode.BadRequest)));
        // a cabinet is not a load
        await api.Problem(await LinkRaw(c.PduA, null, c.Cabinet, null), HttpStatusCode.BadRequest);
        // the load port must be on the load (here: an inlet of PDU-B given for the server)
        Assert.Contains("not on", Detail(await api.Problem(await LinkRaw(c.PduA, Port(c.Ports[c.PduA], "outlet", 2), c.Server, Port(c.Ports[c.PduB], "inlet", 1)), HttpStatusCode.BadRequest)));
        // an outlet given as the load port
        Assert.Contains("is an outlet", Detail(await api.Problem(await LinkRaw(c.Fpdu1, Port(c.Ports[c.Fpdu1], "outlet", 2), c.PduB, Port(c.Ports[c.PduB], "outlet", 1)), HttpStatusCode.BadRequest)));
        // the server's inlet 1 already has its upstream link
        Assert.Contains("already fed from", Detail(await api.Problem(await LinkRaw(c.PduB, Port(c.Ports[c.PduB], "outlet", 2), c.Server, Port(c.Ports[c.Server], "inlet", 1)), HttpStatusCode.Conflict)));
        // FPDU1 outlet 1 already feeds PDU-A
        Assert.Contains("already feeds", Detail(await api.Problem(await LinkRaw(c.Fpdu1, Port(c.Ports[c.Fpdu1], "outlet", 1), c.PduB, null, "B"), HttpStatusCode.Conflict)));
        // feed must be A or B
        await api.Problem(await LinkRaw(c.Fpdu1, null, c.PduB, null, "C"), HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task A_link_that_closes_a_loop_is_rejected()
    {
        var c = await ChainAsync();
        // UPS1 feeds FPDU1 → PDU-A; FPDU1 feeding UPS1 or PDU-A feeding FPDU1 would loop
        Assert.Contains("loop", Detail(await api.Problem(await LinkRaw(c.Fpdu1, Port(c.Ports[c.Fpdu1], "outlet", 2), c.Ups1, null), HttpStatusCode.Conflict)));
        Assert.Contains("loop", Detail(await api.Problem(await LinkRaw(c.PduA, Port(c.Ports[c.PduA], "outlet", 2), c.Fpdu1, null), HttpStatusCode.Conflict)));
        // moving an existing link so it would loop is rejected too
        var r = await api.PutRaw($"/api/power/links/{c.Links["pdua-srv"]}", new { sourceItemId = c.PduA, loadItemId = c.Fpdu1, feed = "A" });
        Assert.Contains("loop", Detail(await api.Problem(r, HttpStatusCode.Conflict)));
        // a second feed into the same item from elsewhere is fine
        await api.Ok(await LinkRaw(c.Ups2, Port(c.Ports[c.Ups2], "outlet", 2), c.Fpdu1, null, "B"));
    }

    [Fact]
    public async Task Trace_walks_every_feed_up_to_the_generator()
    {
        var c = await ChainAsync();
        var t = await api.Get($"/api/power/trace/{c.Server}");
        var paths = t["paths"]!.AsArray();
        Assert.Equal(2, paths.Count);
        Assert.Equal(["A", "B"], paths.Select(p => p!["feed"]!.GetValue<string>()));
        var a = paths[0]!["hops"]!.AsArray().Select(h => h!["itemId"]!.GetValue<long>()).ToArray();
        Assert.Equal([c.Server, c.PduA, c.Fpdu1, c.Ups1, c.Gen], a);
        Assert.Equal(c.Ups1, paths[0]!["upsId"]!.GetValue<long>());
        Assert.Equal([c.Server, c.PduB, c.Fpdu2, c.Ups2, c.Gen], paths[1]!["hops"]!.AsArray().Select(h => h!["itemId"]!.GetValue<long>()));
        // the second hop says which outlet feeds which inlet
        var hop = paths[0]!["hops"]![1]!;
        Assert.Equal("Out 1", hop["sourcePortName"]!.GetValue<string>());
        Assert.Equal("In 1", hop["loadPortName"]!.GetValue<string>());
    }

    [Fact]
    public async Task Path_runs_from_the_generator_to_the_rack_on_each_feed()
    {
        var c = await ChainAsync();
        static string[] Lines(JsonNode p) => [.. p["lines"]!.AsArray().Select(l => $"{l!["fromId"]}>{l["toId"]}:{l["feed"]!.GetValue<string>()}")];
        static string[] Nodes(JsonNode p) => [.. p["nodes"]!.AsArray().Select(n => $"{n!["itemId"]}:{n["side"]!.GetValue<string>()}:{string.Join("", n["feeds"]!.AsArray().Select(f => f!.GetValue<string>()))}")];

        // a rack: both feeds up to the generator; what is in the rack counts as the rack
        var rack = await api.Get($"/api/power/path/{c.Cabinet}");
        Assert.Equal(new[]
        {
            $"{c.Fpdu1}>{c.Cabinet}:A", $"{c.Gen}>{c.Ups1}:A", $"{c.Ups1}>{c.Fpdu1}:A",
            $"{c.Fpdu2}>{c.Cabinet}:B", $"{c.Gen}>{c.Ups2}:B", $"{c.Ups2}>{c.Fpdu2}:B",
        }.Order(), Lines(rack).Order());
        Assert.Equal(new[] { $"{c.Gen}:up:AB", $"{c.Ups1}:up:A", $"{c.Ups2}:up:B", $"{c.Fpdu1}:up:A", $"{c.Fpdu2}:up:B" }.Order(), Nodes(rack).Order());
        Assert.Equal("generator", rack["nodes"]![0]!["itemClass"]!.GetValue<string>());          // from the top down

        // a UPS: up to the generator, down to the rack through its floor PDU
        var ups = await api.Get($"/api/power/path/{c.Ups1}");
        Assert.Equal(new[] { $"{c.Gen}>{c.Ups1}:A", $"{c.Ups1}>{c.Fpdu1}:A", $"{c.Fpdu1}>{c.Cabinet}:A" }.Order(), Lines(ups).Order());
        Assert.Equal(new[] { $"{c.Gen}:up:A", $"{c.Fpdu1}:down:A", $"{c.Cabinet}:down:A" }.Order(), Nodes(ups).Order());

        // a generator has nothing above it; a server has nothing below it
        var gen = await api.Get($"/api/power/path/{c.Gen}");
        Assert.DoesNotContain(gen["nodes"]!.AsArray(), n => n!["side"]!.GetValue<string>() == "up");
        Assert.Equal(6, gen["lines"]!.AsArray().Count);
        await api.Problem(await api.Http.GetAsync("/api/power/path/999999999", TestApi.Ct), HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Downstream_lists_fed_items_and_what_loses_power()
    {
        var c = await ChainAsync();
        var d = await api.Get($"/api/power/downstream/{c.Ups1}");
        var items = d["items"]!.AsArray().ToDictionary(i => i!["itemId"]!.GetValue<long>());
        Assert.Equal([c.Fpdu1, c.PduA, c.Server], items.Keys.Order());
        Assert.True(items[c.PduA]!["losesPower"]!.GetValue<bool>());
        Assert.False(items[c.Server]!["losesPower"]!.GetValue<bool>());     // still fed by B
        var rack = d["racks"]!.AsArray().Single()!;
        Assert.Equal(c.Cabinet, rack["cabinetId"]!.GetValue<long>());
        Assert.Equal(["A"], rack["feeds"]!.AsArray().Select(f => f!.GetValue<string>()));
        Assert.False(rack["losesPower"]!.GetValue<bool>());
        Assert.Equal(400, d["budgetW"]!.GetValue<double>());
        Assert.Equal(0, d["budgetLostW"]!.GetValue<double>());

        var g = await api.Get($"/api/power/downstream/{c.Gen}");
        Assert.True(g["items"]!.AsArray().Single(i => i!["itemId"]!.GetValue<long>() == c.Server)!["losesPower"]!.GetValue<bool>());
        Assert.True(g["racks"]!.AsArray().Single()!["losesPower"]!.GetValue<bool>());
        Assert.Equal(400, g["budgetLostW"]!.GetValue<double>());
    }

    [Fact]
    public async Task Warnings_report_same_UPS_single_feed_and_missing_upstream()
    {
        var c = await ChainAsync();
        Assert.Empty((await api.Get($"/api/power/warnings?locationId={c.Room}")).AsArray());

        // mis-wire: PDU-B from FPDU1 → both rack feeds on UPS1; the server is not reported again
        await api.Put($"/api/power/links/{c.Links["fpdu2-pdub"]}",
            new { sourceItemId = c.Fpdu1, sourcePortId = Port(c.Ports[c.Fpdu1], "outlet", 2), loadItemId = c.PduB, loadPortId = Port(c.Ports[c.PduB], "inlet", 1), feed = "B" });
        var w = (await api.Get($"/api/power/warnings?locationId={c.Room}")).AsArray().Single()!;
        Assert.Equal("same_ups", w["kind"]!.GetValue<string>());
        Assert.Equal("critical", w["severity"]!.GetValue<string>());
        Assert.Equal(c.Cabinet, w["itemId"]!.GetValue<long>());
        Assert.Equal([c.Ups1], w["relatedItemIds"]!.AsArray().Select(x => x!.GetValue<long>()));

        // remove PDU-B's feed → the rack has one feed and PDU-B no upstream link
        Assert.Equal(HttpStatusCode.NoContent, (await api.Http.DeleteAsync($"/api/power/links/{c.Links["fpdu2-pdub"]}", TestApi.Ct)).StatusCode);
        var kinds = (await api.Get($"/api/power/warnings?locationId={c.Room}")).AsArray()
            .Select(x => (x!["kind"]!.GetValue<string>(), x["itemId"]!.GetValue<long>())).Order().ToList();
        Assert.Equal([("no_upstream", c.PduB), ("single_feed", c.Cabinet)], kinds);
    }

    [Fact]
    public async Task Chain_stops_at_the_floor_PDUs_and_ports_show_their_links()
    {
        var c = await ChainAsync();
        var chain = (await api.Get($"/api/power/chain?locationId={c.Room}")).AsArray();
        // the generator, each UPS with its floor PDU; rack PDUs and devices are on the rack
        Assert.Equal([(c.Gen, 0), (c.Ups1, 1), (c.Fpdu1, 2), (c.Ups2, 1), (c.Fpdu2, 2)],
            chain.Select(n => (n!["itemId"]!.GetValue<long>(), n["depth"]!.GetValue<int>())));
        Assert.Equal(c.Ups1, chain[2]!["parentId"]!.GetValue<long>());
        Assert.Equal(3, chain[2]!["freeOutlets"]!.GetValue<int>());
        Assert.Null(chain[1]!["otherFailsKw"]);                           // nothing is measured

        var ports = (await api.Get($"/api/power/ports?itemId={c.Server}")).AsArray();
        Assert.All(ports, p => Assert.NotNull(p!["linkId"]));
        Assert.Equal(c.PduA, ports[0]!["otherItemId"]!.GetValue<long>());
        var links = (await api.Get($"/api/power/links?itemId={c.Server}")).AsArray();
        Assert.Equal(2, links.Count);
        var sources = (await api.Get($"/api/power/sources?locationId={c.Room}")).AsArray();
        Assert.Equal(7, sources.Count);
        Assert.Equal(3, sources.Single(s => s!["id"]!.GetValue<long>() == c.PduA)!["freeOutlets"]!.GetValue<int>());
    }

    /// <summary>A rack with two rack PDUs and two servers, nothing connected.</summary>
    private async Task<(long Rack, long PduA, long PduB, long Low, long High)> BareRackAsync(long room)
    {
        var make = await api.MakeAsync();
        var rpduM = await PortedModelAsync(make, "rack_pdu", "zero_u", 1, 2);
        var srvM = await PortedModelAsync(make, "server", "rackable", 2, 0, 1);
        var rack = await api.CabinetAsync(room, await api.CabinetModelAsync(make));
        var a = await api.MountAsync(rpduM, rack, null, cls: "rack_pdu");
        var b = await api.MountAsync(rpduM, rack, null, cls: "rack_pdu");
        return (rack, a, b, await api.MountAsync(srvM, rack, 5), await api.MountAsync(srvM, rack, 20));
    }

    [Fact]
    public async Task A_new_rack_is_connected_with_its_devices_in_one_save()
    {
        var c = await ChainAsync();
        var r = await BareRackAsync(c.Room);
        var url = $"/api/power/racks/{r.Rack}";
        var bare = await api.Get(url);
        // from the top of the rack down
        Assert.Equal([r.High, r.Low], bare["devices"]!.AsArray().Select(d => d!["id"]!.GetValue<long>()));
        var feeds = bare["feeds"]!.AsArray().Select((f, i) => new { pduId = f!["pduId"]!.GetValue<long>(), sourceId = i == 0 ? c.Fpdu1 : c.Fpdu2, breakerId = Port(c.Ports[i == 0 ? c.Fpdu1 : c.Fpdu2], "outlet", 2) }).ToList();
        var supplies = bare["devices"]!.AsArray().SelectMany((d, n) => d!["supplies"]!.AsArray().Select((s, i) => new
        {
            deviceId = d["id"]!.GetValue<long>(), inletId = s!["inletId"]!.GetValue<long>(), outletId = bare["feeds"]![i]!["freeOutlets"]![n]!["id"]!.GetValue<long>(),
        })).ToList();
        Assert.Equal(4, supplies.Count);

        await api.Ok(await api.PutRaw(url, new { feeds, supplies }));
        var rack = await api.Get(url);
        Assert.Equal(["A", "B"], rack["feeds"]!.AsArray().Select(f => f!["feed"]!.GetValue<string>()));
        Assert.Equal([c.Gen, c.Ups1, c.Fpdu1], rack["feeds"]![0]!["paths"]![0]!.AsArray().Select(h => h!["itemId"]!.GetValue<long>()));
        Assert.Equal(["A Out 1", "B Out 1"], rack["devices"]![0]!["supplies"]!.AsArray().Select(s => $"{s!["feed"]!.GetValue<string>()} {s["outlet"]!.GetValue<string>()}"));
        Assert.Empty(rack["feeds"]![0]!["freeOutlets"]!.AsArray());
        Assert.Empty((await api.Get($"/api/power/warnings?locationId={c.Room}")).AsArray());

        // B to the floor PDU of A: the same link, moved, and both on one UPS
        var pduB = feeds[1].pduId;
        var before = Link(await api.Get($"/api/power/links?itemId={pduB}"));
        var moved = await api.Ok(await api.PutRaw(url, new { feeds = new[] { new { pduId = pduB, sourceId = c.Fpdu1, breakerId = Port(c.Ports[c.Fpdu1], "outlet", 3) } } }));
        Assert.Single(moved["sharedUps"]!.AsArray());
        Assert.Equal(before, Link(await api.Get($"/api/power/links?itemId={pduB}")));

        // what cannot feed a rack, a breaker of another unit, and what is no rack
        async Task<JsonNode> Bad(long rackId, long source, long? breaker, HttpStatusCode code) =>
            await api.Problem(await api.PutRaw($"/api/power/racks/{rackId}", new { feeds = new[] { new { pduId = pduB, sourceId = source, breakerId = breaker } } }), code);
        Assert.Contains("not a floor PDU or UPS", (await Bad(r.Rack, c.Gen, null, HttpStatusCode.BadRequest)).ToJsonString());
        await Bad(r.Rack, c.Fpdu2, Port(c.Ports[c.Fpdu1], "outlet", 4), HttpStatusCode.BadRequest);
        await Bad(c.Server, c.Fpdu1, null, HttpStatusCode.NotFound);

        long Link(JsonNode links) => links.AsArray().Single(l => l!["loadItemId"]!.GetValue<long>() == pduB)!["id"]!.GetValue<long>();
    }

    [Fact]
    public async Task A_device_that_is_not_plugged_in_is_a_warning_unless_its_rack_has_no_feed()
    {
        var c = await ChainAsync();
        async Task<List<(string, long)>> Kinds() => (await api.Get($"/api/power/warnings?locationId={c.Room}")).AsArray()
            .Select(x => (x!["kind"]!.GetValue<string>(), x["itemId"]!.GetValue<long>())).ToList();
        foreach (var key in new[] { "pdua-srv", "pdub-srv" })
            Assert.Equal(HttpStatusCode.NoContent, (await api.Http.DeleteAsync($"/api/power/links/{c.Links[key]}", TestApi.Ct)).StatusCode);
        Assert.Equal([("not_connected", c.Server)], await Kinds());
        foreach (var key in new[] { "fpdu1-pdua", "fpdu2-pdub" })
            Assert.Equal(HttpStatusCode.NoContent, (await api.Http.DeleteAsync($"/api/power/links/{c.Links[key]}", TestApi.Ct)).StatusCode);
        Assert.DoesNotContain(await Kinds(), k => k.Item1 == "not_connected");
    }

    [Fact]
    public async Task A_rack_is_saved_in_one_go_so_plugs_can_change_places()
    {
        var c = await ChainAsync();
        var url = $"/api/power/racks/{c.Cabinet}";
        long Out(long item, int i) => Port(c.Ports[item], "outlet", i);
        long In(int i) => Port(c.Ports[c.Server], "inlet", i);
        async Task<JsonNode> Save(object body) => await api.Ok(await api.PutRaw(url, body));

        // both supplies swap outlets, B of the rack goes to breaker 3
        var saved = await Save(new
        {
            feeds = new[] { new { pduId = c.PduB, sourceId = c.Fpdu2, breakerId = Out(c.Fpdu2, 3) } },
            supplies = new[] { new { deviceId = c.Server, inletId = In(1), outletId = Out(c.PduB, 1) }, new { deviceId = c.Server, inletId = In(2), outletId = Out(c.PduA, 1) } },
        });
        Assert.Equal(Out(c.Fpdu2, 3), saved["feeds"]![1]!["breakerId"]!.GetValue<long>());
        Assert.Equal([Out(c.PduB, 1), Out(c.PduA, 1)], saved["devices"]![0]!["supplies"]!.AsArray().Select(s => s!["outletId"]!.GetValue<long>()));

        // a wrong part saves nothing at all
        var r = await api.PutRaw(url, new
        {
            feeds = new[] { new { pduId = c.PduA, sourceId = (long?)null } },
            supplies = new[] { new { deviceId = c.Server, inletId = In(1), outletId = Out(c.PduA, 1) } },
        });
        Assert.Contains("already feeds", Detail(await api.Problem(r, HttpStatusCode.Conflict)));
        Assert.Equal(c.Fpdu1, (await api.Get(url))["feeds"]![0]!["sourceId"]!.GetValue<long>());
        await api.Problem(await api.PutRaw(url, new { feeds = new[] { new { pduId = c.PduA, sourceId = c.Fpdu1 } } }), HttpStatusCode.BadRequest);              // no breaker
        await api.Problem(await api.PutRaw(url, new { supplies = new[] { new { deviceId = c.Server, inletId = In(1), outletId = Out(c.Fpdu1, 4) } } }), HttpStatusCode.BadRequest);  // not in this rack

        // unplug, then plug in again
        saved = await Save(new { feeds = new[] { new { pduId = c.PduA, sourceId = (long?)null } }, supplies = new[] { new { deviceId = c.Server, inletId = In(1), outletId = (long?)null } } });
        Assert.Null(saved["feeds"]![0]!["sourceId"]);
        Assert.Null(saved["devices"]![0]!["supplies"]![0]!["linkId"]);
        saved = await Save(new { feeds = new[] { new { pduId = c.PduA, sourceId = c.Fpdu1, breakerId = Out(c.Fpdu1, 1) } }, supplies = new[] { new { deviceId = c.Server, inletId = In(1), outletId = Out(c.PduA, 2) } } });
        Assert.Equal("A", saved["devices"]![0]!["supplies"]![0]!["feed"]!.GetValue<string>());
        Assert.Equal([c.Gen, c.Ups1, c.Fpdu1], saved["feeds"]![0]!["paths"]![0]!.AsArray().Select(h => h!["itemId"]!.GetValue<long>()));
    }
}
