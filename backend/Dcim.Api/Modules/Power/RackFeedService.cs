using Dcim.Api.Common;
using Dcim.Api.Common.Errors;
using Dcim.Api.Common.Security;
using Dcim.Api.Database;
using Dcim.Api.Database.Entities;
using Microsoft.EntityFrameworkCore;

namespace Dcim.Api.Modules.Power;

/// <summary>
/// The Power page: the chain from the generators down to the floor PDUs, both feeds of a rack with what is plugged into them,
/// and saving a rack as a whole.
/// </summary>
public sealed class RackFeedService(DcimDbContext db, PowerService power, LocationScope scope)
{
    private static readonly string[] ChainOrder = [ItemClasses.Generator, ItemClasses.Ups, ItemClasses.FloorPdu];

    // =========================================================== chain
    /// <summary>
    /// Generators, UPSs and floor PDUs in tree order, with the load of each now and when the other feed of its racks is off.
    /// Rack PDUs and devices are left out: they show on the rack.
    /// </summary>
    public async Task<List<PowerChainNodeDto>> ChainAsync(long? locationId, CancellationToken ct)
    {
        var graph = await PowerGraph.LoadAsync(db, ct);
        var allowed = await scope.NarrowAsync(locationId, ct);
        var measured = await power.MeasuredKwAsync(ct);
        var limits = await db.PowerEquipmentDetails.AsNoTracking().Select(d => new { d.ItemId, d.RatingKw, d.RatingKva }).ToDictionaryAsync(d => d.ItemId, ct);
        var used = graph.Links.Where(l => l.SourcePortId is not null).Select(l => l.SourcePortId!.Value).ToHashSet();
        var outlets = graph.Ports.Values.Where(p => p.Kind == "outlet").ToLookup(p => p.ItemId);
        var rackPdus = graph.Nodes.Values.Where(n => n.ItemClass == ItemClasses.RackPdu && n.CabinetId is not null).ToLookup(n => n.CabinetId!.Value);

        bool InChain(PowerGraph.Node n) => ChainOrder.Contains(n.ItemClass) && n.Status != ItemStatuses.Archived;
        var nodes = graph.Nodes.Values.Where(InChain).ToDictionary(n => n.Id, n =>
        {
            var below = graph.Below(n.Id);
            var shown = allowed is null || allowed.Contains(n.LocationId) || below.Keys.Any(id => allowed.Contains(graph.Nodes[id].LocationId));
            return (Shown: shown, OtherFails: n.ItemClass == ItemClasses.Generator ? null : OtherFailsKw(n.Id, below.Keys));
        });

        var rows = new List<PowerChainNodeDto>();
        foreach (var root in graph.Nodes.Values
                     .Where(n => InChain(n) && !graph.Upstream(n.Id).Any(l => InChain(graph.Nodes[l.SourceItemId])))
                     .OrderBy(n => Array.IndexOf(ChainOrder, n.ItemClass)).ThenBy(n => n.Name, StringComparer.OrdinalIgnoreCase))
            Walk(root, null, 0, [root.Id]);
        return rows;

        void Walk(PowerGraph.Node n, PowerGraph.Node? parent, int depth, HashSet<long> onPath)
        {
            if (!nodes[n.Id].Shown) return;
            var limit = limits.GetValueOrDefault(n.Id);
            var kw = limit?.RatingKw;
            rows.Add(new PowerChainNodeDto(n.Id, n.Name, n.ItemClass, n.Status, depth, parent?.Id, parent?.Name,
                measured.TryGetValue(n.Id, out var now) ? now : null, nodes[n.Id].OtherFails,
                kw ?? limit?.RatingKva, kw is null && limit?.RatingKva is not null ? "kVA" : "kW",
                outlets[n.Id].Count(), outlets[n.Id].Count(p => !used.Contains(p.Id))));
            foreach (var l in graph.Downstream(n.Id).OrderBy(l => PortIndex(graph, l.SourcePortId)).ThenBy(l => graph.Nodes[l.LoadItemId].Name, StringComparer.OrdinalIgnoreCase).DistinctBy(l => l.LoadItemId))
            {
                var child = graph.Nodes[l.LoadItemId];
                if (!InChain(child) || !onPath.Add(child.Id)) continue;
                Walk(child, n, depth + 1, onPath);
                onPath.Remove(child.Id);
            }
        }

        // everything its racks draw; null as soon as one of them is not measured, so the figure is never too low
        double? OtherFailsKw(long id, IEnumerable<long> below)
        {
            var racks = below.Select(b => graph.Nodes[b].CabinetId).OfType<long>().Distinct().ToList();
            if (racks.Count == 0) return null;
            double sum = 0;
            foreach (var rack in racks)
            {
                var kws = rackPdus[rack].Where(p => measured.ContainsKey(p.Id)).Select(p => measured[p.Id]).ToList();
                if (kws.Count == 0) return null;
                sum += kws.Sum();
            }
            if (graph.Nodes[id].ItemClass == ItemClasses.Ups && measured.TryGetValue(id, out var output) && output > 0)
            {
                // what the UPS loses on the way: its output is a little more than what the PDUs below it deliver
                var direct = graph.Downstream(id).Select(l => l.LoadItemId).Distinct().ToList();
                if (direct.All(measured.ContainsKey) && direct.Sum(d => measured[d]) is > 0 and var delivered) sum *= Math.Max(1, output / delivered);
            }
            return Math.Round(sum, 2);
        }
    }

    // =========================================================== racks
    /// <summary>Every rack with what feeds it on A and B, and how many of its devices are not plugged in.</summary>
    public async Task<List<RackFeedsDto>> RacksAsync(long? locationId, CancellationToken ct)
    {
        var graph = await PowerGraph.LoadAsync(db, ct);
        var allowed = await scope.NarrowAsync(locationId, ct);
        var rooms = await db.Locations.AsNoTracking().ToDictionaryAsync(l => l.Id, l => l.Name, ct);
        var contents = Contents(graph);
        return graph.Nodes.Values
            .Where(n => n.ItemClass == ItemClasses.Cabinet && n.Status != ItemStatuses.Archived && (allowed is null || allowed.Contains(n.LocationId)))
            .OrderBy(n => rooms.GetValueOrDefault(n.LocationId)).ThenBy(n => n.Name, StringComparer.OrdinalIgnoreCase)
            .Select(n =>
            {
                var pdus = Pdus(graph, contents[n.Id]);
                return new RackFeedsDto(n.Id, n.Name, n.Status, rooms.GetValueOrDefault(n.LocationId, ""), pdus.Count, Source("A"), Source("B"),
                    Loads(graph, contents[n.Id]).Count(d => !graph.Upstream(d.Id).Any()));

                string? Source(string feed)
                {
                    var names = pdus.Where(p => p.Feed == feed).SelectMany(p => graph.Upstream(p.Node.Id)).Select(l => graph.Nodes[l.SourceItemId].Name).Distinct().ToList();
                    return names.Count == 0 ? null : string.Join(", ", names);
                }
            }).ToList();
    }

    /// <summary>One rack: the way the power comes on each feed, the free outlets of its PDUs, and where every device is plugged in.</summary>
    public async Task<RackPowerDto> RackAsync(long rackId, CancellationToken ct)
    {
        var graph = await PowerGraph.LoadAsync(db, ct);
        var rack = await RackNodeAsync(graph, rackId, ct);
        var index = await LocationIndex.LoadAsync(db, ct);
        var measured = await power.MeasuredKwAsync(ct);
        var contents = Contents(graph)[rackId].ToList();
        var inlets = Inlets(graph);
        var order = await PositionsAsync([rackId], ct);

        var feeds = Pdus(graph, contents).Select(p => (p.Feed, p.Node, Link: FeedLink(graph, p.Node.Id, p.Feed))).Select(p => new RackFeedDto(p.Feed, p.Node.Id, p.Node.Name, p.Node.Status,
                measured.TryGetValue(p.Node.Id, out var kw) ? kw : null,
                p.Link?.SourceItemId, p.Link is null ? null : graph.Nodes[p.Link.SourceItemId].Name, p.Link?.SourcePortId, graph.PortName(p.Link?.SourcePortId),
                graph.PathsUp(p.Node.Id).Where(path => path.Count > 1)
                    .Select(path => path.Skip(1).Select(h => new RackHopDto(h.Node.Id, h.Node.Name, h.Node.ItemClass, graph.PortName(h.Via?.SourcePortId))).Reverse().ToList()).ToList(),
                FreeOutlets(graph, p.Node.Id).Select(o => new RackOutletDto(o.Id, o.Name)).ToList()))
            .ToList();

        var devices = Loads(graph, contents).OrderByDescending(d => order.GetValueOrDefault(d.Id)).ThenBy(d => d.Name, StringComparer.OrdinalIgnoreCase)
            .Select(d =>
            {
                var links = graph.Upstream(d.Id).ToList();
                var ports = inlets[d.Id].ToList();
                var rows = ports.Select((p, i) => Supply(p, links.FirstOrDefault(l => l.LoadPortId == p.Id), i))
                    .Concat(links.Where(l => l.LoadPortId is null).Select(l => Supply(null, l, 0))).ToList();
                return new RackDeviceDto(d.Id, d.Name, d.ItemClass, d.Status, rows);
            }).ToList();

        var letters = new[] { "A", "B" }.Select(f => UpsAbove(graph, contents, f)).ToArray();
        var shared = letters[0].Intersect(letters[1]).Select(id => graph.Nodes[id].Name).Order(StringComparer.OrdinalIgnoreCase).ToList();
        return new RackPowerDto(rack.Id, rack.Name, rack.Status, index.Path(rack.LocationId), feeds, devices, shared);

        RackSupplyDto Supply(PowerGraph.Port? inlet, PowerGraph.Link? link, int i) => new(inlet?.Id, inlet?.Name, link?.Feed ?? FeedOf(i), link?.Id,
            link?.SourceItemId, link is null ? null : graph.Nodes[link.SourceItemId].Name, link?.SourcePortId, graph.PortName(link?.SourcePortId), link?.Status);
    }

    /// <summary>
    /// Saves the feeds and the outlets of one rack together. Every change is checked against the rack as it will be, so two plugs can
    /// change places. All or nothing.
    /// </summary>
    public async Task<RackPowerDto> SaveRackAsync(long rackId, SaveRackDto dto, CancellationToken ct)
    {
        var graph = await PowerGraph.LoadAsync(db, ct);
        var rack = await RackNodeAsync(graph, rackId, ct);
        var contents = Contents(graph)[rackId].ToDictionary(n => n.Id);
        var pdus = Pdus(graph, contents.Values).ToDictionary(p => p.Node.Id, p => p.Feed);
        var inlets = Inlets(graph);
        var hasOutlets = graph.Ports.Values.Where(p => p.Kind == "outlet").Select(p => p.ItemId).ToHashSet();

        // the link it is now (null = not plugged in) and what it becomes (null = unplugged)
        var changes = new List<(PowerGraph.Link? Now, PowerLink? Next)>();
        foreach (var f in dto.Feeds ?? [])
        {
            if (!pdus.TryGetValue(f.PduId, out var feed)) throw ApiException.Invalid("feeds", $"Item {f.PduId} is not a rack PDU in {rack.Name}.");
            var pdu = contents[f.PduId];
            var now = FeedLink(graph, pdu.Id, feed);
            if (f.SourceId is not { } sourceId)
            {
                changes.Add((now, null));
                continue;
            }
            if (!graph.Nodes.TryGetValue(sourceId, out var source) || source.Status == ItemStatuses.Archived) throw ApiException.Invalid("feeds", $"Item {sourceId} does not exist.");
            if (source.ItemClass is not (ItemClasses.FloorPdu or ItemClasses.Ups) && sourceId != now?.SourceItemId) throw ApiException.Invalid("feeds", $"{source.Name} is not a floor PDU or UPS.");
            if (f.BreakerId is { } b ? !IsOutletOf(b, sourceId) : hasOutlets.Contains(sourceId) && !(now?.SourceItemId == sourceId && now.SourcePortId is null))
                throw ApiException.Invalid("feeds", $"Choose a breaker on {source.Name}.");
            if (graph.IsUpstreamOf(pdu.Id, sourceId)) throw ApiException.Conflict($"{source.Name} is fed from {pdu.Name}: the link would make a loop.");
            changes.Add((now, Next(now, source, f.BreakerId, pdu, FreeInlet(pdu.Id), now?.Feed ?? feed)));
        }
        foreach (var s in dto.Supplies ?? [])
        {
            if (!contents.TryGetValue(s.DeviceId, out var device) || PowerGraph.IsSource(device.ItemClass)) throw ApiException.Invalid("supplies", $"Item {s.DeviceId} is not a device in {rack.Name}.");
            var ports = inlets[device.Id].ToList();
            var at = ports.FindIndex(p => p.Id == s.InletId);
            var now = s.InletId is not null ? graph.Upstream(device.Id).FirstOrDefault(l => l.LoadPortId == s.InletId) : graph.Upstream(device.Id).FirstOrDefault(l => l.Id == s.LinkId && l.LoadPortId is null);
            if (at < 0 && now is null) throw ApiException.Invalid("supplies", $"The power supply is not on {device.Name}.");
            if (s.OutletId is not { } outletId)
            {
                changes.Add((now, null));
                continue;
            }
            if (!graph.Ports.TryGetValue(outletId, out var outlet) || outlet.Kind != "outlet" || !pdus.ContainsKey(outlet.ItemId)) throw ApiException.Invalid("supplies", $"The outlet is not on a rack PDU in {rack.Name}.");
            changes.Add((now, Next(now, contents[outlet.ItemId], outletId, device, s.InletId, now?.Feed ?? FeedOf(at))));
        }

        var touched = changes.Select(c => c.Now?.Id).OfType<long>().ToList();
        if (touched.Count != touched.Distinct().Count() || changes.Where(c => c.Now is null && c.Next?.LoadPortId is not null).GroupBy(c => c.Next!.LoadPortId).Any(g => g.Count() > 1))
            throw ApiException.Invalid("supplies", "The same plug is listed twice.");
        // one plug in one outlet, counting only what stays as it is
        var taken = graph.Links.Where(l => l.SourcePortId is not null && !touched.Contains(l.Id)).GroupBy(l => l.SourcePortId!.Value).ToDictionary(g => g.Key, g => g.First().LoadItemId);
        foreach (var next in changes.Select(c => c.Next).OfType<PowerLink>().Where(n => n.SourcePortId is not null))
            if (!taken.TryAdd(next.SourcePortId!.Value, next.LoadItemId))
                throw ApiException.Conflict($"{graph.Nodes[next.SourceItemId].Name} {graph.PortName(next.SourcePortId)} already feeds {graph.Nodes[taken[next.SourcePortId.Value]].Name}.");

        var rows = await db.PowerLinks.Where(l => touched.Contains(l.Id)).ToDictionaryAsync(l => l.Id, ct);
        foreach (var (now, next) in changes)
        {
            var row = now is null ? null : rows.GetValueOrDefault(now.Id);
            if (row is not null && next is not null)
            {
                row.SourceItemId = next.SourceItemId;
                row.SourcePortId = next.SourcePortId;
                row.Status = next.Status;
            }
            else if (row is not null) db.PowerLinks.Remove(row);
            else if (next is not null) db.PowerLinks.Add(next);
        }
        await db.SaveChangesAsync(ct);
        return await RackAsync(rackId, ct);

        bool IsOutletOf(long portId, long itemId) => graph.Ports.TryGetValue(portId, out var p) && p.ItemId == itemId && p.Kind == "outlet";
        long? FreeInlet(long itemId) => inlets[itemId].FirstOrDefault(p => !graph.Upstream(itemId).Any(l => l.LoadPortId == p.Id))?.Id;
        PowerLink Next(PowerGraph.Link? now, PowerGraph.Node source, long? outletId, PowerGraph.Node load, long? inletId, string feed) => new()
        {
            SourceItemId = source.Id, SourcePortId = outletId, LoadItemId = load.Id, LoadPortId = now is null ? inletId : now.LoadPortId, Feed = feed,
            Status = new[] { rack.Status, source.Status, load.Status }.Contains(ItemStatuses.Planned) ? ItemStatuses.Planned : ItemStatuses.Installed,
        };
    }

    // =========================================================== path
    /// <summary>
    /// The way of the power on the floor: what feeds the item, up to the generators, and what it feeds, down to the racks.
    /// A rack stands for everything in it. Going up, a run keeps the feed (A or B) it reaches the item on; going down, the feed of each link.
    /// </summary>
    public async Task<PowerPathDto> PathAsync(long itemId, CancellationToken ct)
    {
        var graph = await PowerGraph.LoadAsync(db, ct);
        if (!graph.Nodes.TryGetValue(itemId, out var item) || item.Status == ItemStatuses.Archived) throw ApiException.NotFound("Item", itemId);
        await scope.EnsureVisibleAsync(item.LocationId, "Item", itemId, ct);
        var allowed = await scope.AllowedAsync(ct);
        long OnFloor(long id) => graph.Nodes[id].CabinetId ?? id;
        var self = OnFloor(itemId);

        var nodes = new Dictionary<long, (string Side, SortedSet<string> Feeds)>();
        var lines = new HashSet<PowerPathLineDto>();
        void Add(long from, long to, string feed, string side)
        {
            if (from == to) return;
            lines.Add(new PowerPathLineDto(from, to, feed));
            var other = side == "up" ? from : to;
            if (other == self) return;
            if (!nodes.TryGetValue(other, out var n)) nodes[other] = n = (side, []);
            n.Feeds.Add(feed);
        }

        // up: from every link that comes into the item (into the rack, for a rack) to the top of the chain
        var into = item.ItemClass == ItemClasses.Cabinet ? graph.FeedsInto(itemId) : graph.Upstream(itemId).ToList();
        var seenUp = new HashSet<(long, string)>();
        foreach (var first in into) Up(first, first.Feed);
        void Up(PowerGraph.Link link, string feed)
        {
            Add(OnFloor(link.SourceItemId), OnFloor(link.LoadItemId), feed, "up");
            if (!seenUp.Add((link.SourceItemId, feed))) return;
            foreach (var above in graph.Upstream(link.SourceItemId)) Up(above, feed);
        }

        // down: a generator, UPS or PDU to everything it feeds; a run ends at the first rack it reaches
        if (PowerGraph.IsSource(item.ItemClass))
        {
            var seenDown = new HashSet<long> { itemId };
            var queue = new Queue<long>([itemId]);
            while (queue.Count > 0)
            {
                var cur = queue.Dequeue();
                foreach (var link in graph.Downstream(cur))
                {
                    Add(OnFloor(cur), OnFloor(link.LoadItemId), link.Feed, "down");
                    if (graph.Nodes[link.LoadItemId].CabinetId is null && seenDown.Add(link.LoadItemId)) queue.Enqueue(link.LoadItemId);
                }
            }
        }

        bool Visible(long id) => allowed is null || allowed.Contains(graph.Nodes[id].LocationId);
        var order = new[] { ItemClasses.Generator, ItemClasses.Ups, ItemClasses.FloorPdu, ItemClasses.Cabinet };
        int Rank(string itemClass) => Array.IndexOf(order, itemClass) is var at and >= 0 ? at : order.Length;
        return new PowerPathDto(item.Id, item.Name, item.ItemClass,
            nodes.Where(n => Visible(n.Key)).Select(n => (Node: graph.Nodes[n.Key], n.Value))
                .OrderBy(n => Rank(n.Node.ItemClass)).ThenBy(n => n.Node.Name.Length).ThenBy(n => n.Node.Name, StringComparer.OrdinalIgnoreCase)
                .Select(n => new PowerPathNodeDto(n.Node.Id, n.Node.Name, n.Node.ItemClass, n.Value.Side, [.. n.Value.Feeds])).ToList(),
            lines.Where(l => Visible(l.FromId) && Visible(l.ToId)).OrderBy(l => l.Feed).ThenBy(l => l.FromId).ThenBy(l => l.ToId).ToList());
    }

    // =========================================================== helpers
    private async Task<PowerGraph.Node> RackNodeAsync(PowerGraph graph, long rackId, CancellationToken ct)
    {
        if (!graph.Nodes.TryGetValue(rackId, out var rack) || rack.ItemClass != ItemClasses.Cabinet || rack.Status == ItemStatuses.Archived) throw ApiException.NotFound("Rack", rackId);
        await scope.EnsureVisibleAsync(rack.LocationId, "Rack", rackId, ct);
        return rack;
    }

    /// <summary>The link that feeds a rack PDU on its side.</summary>
    private static PowerGraph.Link? FeedLink(PowerGraph graph, long pduId, string feed) =>
        graph.Upstream(pduId).FirstOrDefault(l => l.Feed == feed) ?? graph.Upstream(pduId).FirstOrDefault();

    /// <summary>Supply 1 goes to A, 2 to B, 3 to A …</summary>
    private static string FeedOf(int supply) => supply % 2 == 0 ? "A" : "B";

    private static ILookup<long, PowerGraph.Node> Contents(PowerGraph graph) =>
        graph.Nodes.Values.Where(n => n.CabinetId is not null && n.Status != ItemStatuses.Archived).ToLookup(n => n.CabinetId!.Value);

    private static ILookup<long, PowerGraph.Port> Inlets(PowerGraph graph) =>
        graph.Ports.Values.Where(p => p.Kind == "inlet").OrderBy(p => p.PortIndex).ToLookup(p => p.ItemId);

    /// <summary>What needs power in a rack: devices with an inlet or a feed.</summary>
    private static IEnumerable<PowerGraph.Node> Loads(PowerGraph graph, IEnumerable<PowerGraph.Node> inRack) =>
        inRack.Where(n => !PowerGraph.IsSource(n.ItemClass) && (graph.HasInlet(n.Id) || graph.Upstream(n.Id).Any()));

    private static List<PowerGraph.Port> FreeOutlets(PowerGraph graph, long itemId)
    {
        var used = graph.Downstream(itemId).Select(l => l.SourcePortId).ToHashSet();
        return graph.Ports.Values.Where(p => p.ItemId == itemId && p.Kind == "outlet" && !used.Contains(p.Id)).OrderBy(p => p.PortIndex).ToList();
    }

    /// <summary>The rack PDUs with their side: the feed they are on, else the letter their name ends with, else the side that has the fewest.</summary>
    private static List<(string Feed, PowerGraph.Node Node)> Pdus(PowerGraph graph, IEnumerable<PowerGraph.Node> inRack)
    {
        var sides = new List<(string Feed, PowerGraph.Node Node)>();
        var open = new List<PowerGraph.Node>();
        foreach (var p in inRack.Where(n => n.ItemClass == ItemClasses.RackPdu).OrderBy(n => n.Name, StringComparer.OrdinalIgnoreCase))
        {
            var feed = graph.Upstream(p.Id).Select(l => l.Feed).Order().FirstOrDefault()
                       ?? (p.Name.Length > 1 && !char.IsLetterOrDigit(p.Name[^2]) && char.ToUpperInvariant(p.Name[^1]) is 'A' or 'B' ? p.Name[^1..].ToUpperInvariant() : null);
            if (feed is null) open.Add(p);
            else sides.Add((feed, p));
        }
        foreach (var p in open) sides.Add((sides.Count(s => s.Feed == "A") <= sides.Count(s => s.Feed == "B") ? "A" : "B", p));
        return [.. sides.OrderBy(s => s.Feed, StringComparer.Ordinal).ThenBy(s => s.Node.Name, StringComparer.OrdinalIgnoreCase)];
    }

    private static HashSet<long> UpsOf(PowerGraph graph, long sourceId) =>
        graph.Nodes[sourceId].ItemClass == ItemClasses.Ups ? [sourceId] : graph.UpsAbove(sourceId);

    private static HashSet<long> UpsAbove(PowerGraph graph, IEnumerable<PowerGraph.Node> inRack, string feed) =>
        Pdus(graph, inRack).SelectMany(p => graph.Upstream(p.Node.Id)).Where(l => l.Feed == feed).SelectMany(l => UpsOf(graph, l.SourceItemId)).ToHashSet();

    private static int PortIndex(PowerGraph graph, long? portId) =>
        portId is { } id && graph.Ports.TryGetValue(id, out var p) ? p.PortIndex : int.MaxValue;

    /// <summary>The unit each device of the racks stands on: lists run from the top of the rack down, as the rack does.</summary>
    private Task<Dictionary<long, int>> PositionsAsync(List<long> rackIds, CancellationToken ct) =>
        db.Items.AsNoTracking().Where(i => i.CabinetId != null && rackIds.Contains(i.CabinetId.Value) && i.UPosition != null).ToDictionaryAsync(i => i.Id, i => i.UPosition!.Value, ct);
}
