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
    public async Task Tree_starts_at_the_generator_and_ports_show_their_links()
    {
        var c = await ChainAsync();
        var tree = await api.Get($"/api/power/tree?locationId={c.Room}");
        var root = tree["roots"]!.AsArray().Single()!;
        Assert.Equal(c.Gen, root["itemId"]!.GetValue<long>());
        Assert.Equal(1, root["loads"]!.GetValue<int>());                  // the server, once
        Assert.Equal(400, root["budgetW"]!.GetValue<double>());
        var ups = root["children"]!.AsArray();
        Assert.Equal([c.Ups1, c.Ups2], ups.Select(u => u!["itemId"]!.GetValue<long>()));
        var leaf = ups[0]!["children"]![0]!["children"]![0]!["children"]![0]!;
        Assert.Equal(c.Server, leaf["itemId"]!.GetValue<long>());
        Assert.Equal("A", leaf["feed"]!.GetValue<string>());
        Assert.Null(leaf["capacityKw"]);                                 // loads have no rating
        Assert.Null(leaf["measuredKw"]);

        var ports = (await api.Get($"/api/power/ports?itemId={c.Server}")).AsArray();
        Assert.All(ports, p => Assert.NotNull(p!["linkId"]));
        Assert.Equal(c.PduA, ports[0]!["otherItemId"]!.GetValue<long>());
        var links = (await api.Get($"/api/power/links?itemId={c.Server}")).AsArray();
        Assert.Equal(2, links.Count);
        var sources = (await api.Get($"/api/power/sources?locationId={c.Room}")).AsArray();
        Assert.Equal(7, sources.Count);
        Assert.Equal(3, sources.Single(s => s!["id"]!.GetValue<long>() == c.PduA)!["freeOutlets"]!.GetValue<int>());
    }
}
