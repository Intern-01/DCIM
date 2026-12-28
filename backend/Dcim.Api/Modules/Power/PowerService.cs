using Dcim.Api.Common;
using Dcim.Api.Common.Errors;
using Dcim.Api.Database;
using Dcim.Api.Database.Entities;
using Dcim.Api.Modules.Telemetry;
using FluentValidation;
using Microsoft.EntityFrameworkCore;

namespace Dcim.Api.Modules.Power;

public sealed class PowerLinkWriteValidator : AbstractValidator<PowerLinkWriteDto>
{
    public PowerLinkWriteValidator()
    {
        RuleFor(x => x.SourceItemId).GreaterThan(0).WithMessage("Pick the source.");
        RuleFor(x => x.LoadItemId).GreaterThan(0).WithMessage("Pick the load.");
        RuleFor(x => x.Feed).Must(f => f is "A" or "B").WithMessage("Feed is A or B.");
        RuleFor(x => x.Status).Must(s => s is ItemStatuses.Planned or ItemStatuses.Installed).WithMessage("Status is planned or installed.");
    }
}

/// <summary>Power chain (M05): links, trace, downstream and wiring warnings.</summary>
public sealed class PowerService(DcimDbContext db, IValidator<PowerLinkWriteDto> validator, LatestValueCache cache)
{
    private static readonly string[] MeasuredKwRoles = ["pdu_kw", "ups_output_kw", "gen_output_kw"];
    /// <summary>Items the wiring checks look at (planned too, so a design is checked before it is installed).</summary>
    private static readonly HashSet<string> CheckedStatuses = [ItemStatuses.Planned, ItemStatuses.Installed, ItemStatuses.PoweredOff];
    private static readonly string[] SourceOrder = [ItemClasses.Generator, ItemClasses.Ups, ItemClasses.FloorPdu, ItemClasses.RackPdu];

    // =========================================================== links
    public async Task<List<PowerLinkDto>> LinksAsync(long? itemId, long? locationId, CancellationToken ct)
    {
        var graph = await PowerGraph.LoadAsync(db, ct);
        var scope = await ScopeAsync(locationId, ct);
        return graph.Links
            .Where(l => itemId is null || l.SourceItemId == itemId || l.LoadItemId == itemId)
            .Where(l => scope is null || scope.Contains(graph.Nodes[l.SourceItemId].LocationId) || scope.Contains(graph.Nodes[l.LoadItemId].LocationId))
            .OrderBy(l => graph.Nodes[l.SourceItemId].Name).ThenBy(l => PortIndex(graph, l.SourcePortId)).ThenBy(l => graph.Nodes[l.LoadItemId].Name)
            .Select(l => ToDto(graph, l)).ToList();
    }

    public async Task<PowerLinkDto> CreateLinkAsync(PowerLinkWriteDto dto, CancellationToken ct)
    {
        var graph = await ValidateLinkAsync(dto, null, ct);
        var link = new PowerLink
        {
            SourceItemId = dto.SourceItemId, SourcePortId = dto.SourcePortId, LoadItemId = dto.LoadItemId, LoadPortId = dto.LoadPortId,
            Feed = dto.Feed, Status = dto.Status,
        };
        db.PowerLinks.Add(link);
        await db.SaveChangesAsync(ct);
        return ToDto(graph, Row(link));
    }

    public async Task<PowerLinkDto> UpdateLinkAsync(long id, PowerLinkWriteDto dto, CancellationToken ct)
    {
        var link = await db.PowerLinks.FirstOrDefaultAsync(l => l.Id == id, ct) ?? throw ApiException.NotFound("Power link", id);
        var graph = await ValidateLinkAsync(dto, id, ct);
        link.SourceItemId = dto.SourceItemId;
        link.SourcePortId = dto.SourcePortId;
        link.LoadItemId = dto.LoadItemId;
        link.LoadPortId = dto.LoadPortId;
        link.Feed = dto.Feed;
        link.Status = dto.Status;
        await db.SaveChangesAsync(ct);
        return ToDto(graph, Row(link));
    }

    public async Task DeleteLinkAsync(long id, CancellationToken ct)
    {
        var link = await db.PowerLinks.FirstOrDefaultAsync(l => l.Id == id, ct) ?? throw ApiException.NotFound("Power link", id);
        db.PowerLinks.Remove(link);
        await db.SaveChangesAsync(ct);
    }

    /// <summary>The item's ports and what each one is plugged into.</summary>
    public async Task<List<PowerPortUseDto>> PortsAsync(long itemId, CancellationToken ct)
    {
        var graph = await PowerGraph.LoadAsync(db, ct);
        if (!graph.Nodes.ContainsKey(itemId)) throw ApiException.NotFound("Item", itemId);
        var measured = await MeasuredKwAsync(ct);
        var ports = await db.PowerPorts.AsNoTracking().Where(p => p.ItemId == itemId).OrderBy(p => p.Kind).ThenBy(p => p.PortIndex).ToListAsync(ct);
        return ports.Select(p =>
        {
            var link = p.Kind == "inlet"
                ? graph.Upstream(itemId).FirstOrDefault(l => l.LoadPortId == p.Id)
                : graph.Downstream(itemId).FirstOrDefault(l => l.SourcePortId == p.Id);
            var otherId = link is null ? (long?)null : p.Kind == "inlet" ? link.SourceItemId : link.LoadItemId;
            var otherPort = link is null ? null : graph.PortName(p.Kind == "inlet" ? link.SourcePortId : link.LoadPortId);
            var other = otherId is { } o ? graph.Nodes[o] : null;
            return new PowerPortUseDto(p.Id, p.Name, p.PortIndex, p.Kind, p.Connector, p.BudgetedW, link?.Id, otherId,
                other?.Name, otherPort, link?.Feed, link?.Status, other?.CabinetId, CabinetName(graph, other?.CabinetId),
                otherId is { } id && measured.TryGetValue(id, out var kw) ? kw : null);
        }).ToList();
    }

    /// <summary>Items that can feed others, with free outlets (for the link editor).</summary>
    public async Task<List<PowerSourceDto>> SourcesAsync(long? locationId, string? search, CancellationToken ct)
    {
        var graph = await PowerGraph.LoadAsync(db, ct);
        var index = await LocationIndex.LoadAsync(db, ct);
        var scope = locationId is { } loc ? index.SelfAndDescendants(loc) : null;
        var used = graph.Links.Where(l => l.SourcePortId is not null).Select(l => l.SourcePortId!.Value).ToHashSet();
        var outlets = graph.Ports.Values.Where(p => p.Kind == "outlet").ToLookup(p => p.ItemId);
        return graph.Nodes.Values
            .Where(n => PowerGraph.IsSource(n.ItemClass) && n.Status != ItemStatuses.Archived)
            .Where(n => scope is null || scope.Contains(n.LocationId))
            .Where(n => string.IsNullOrWhiteSpace(search) || n.Name.Contains(search.Trim(), StringComparison.OrdinalIgnoreCase))
            .OrderBy(n => Array.IndexOf(SourceOrder, n.ItemClass)).ThenBy(n => n.Name, StringComparer.OrdinalIgnoreCase)
            .Select(n => new PowerSourceDto(n.Id, n.Name, n.ItemClass, n.Status, n.CabinetId, CabinetName(graph, n.CabinetId), index.Path(n.LocationId),
                outlets[n.Id].Count(), outlets[n.Id].Count(p => !used.Contains(p.Id))))
            .ToList();
    }

    // =========================================================== trace / downstream
    /// <summary>Every path from the item up to the top of the chain (generator, or the highest source with no upstream link).</summary>
    public async Task<TraceDto> TraceAsync(long itemId, CancellationToken ct)
    {
        var graph = await PowerGraph.LoadAsync(db, ct);
        if (!graph.Nodes.TryGetValue(itemId, out var item)) throw ApiException.NotFound("Item", itemId);
        var paths = graph.PathsUp(itemId)
            .Where(p => p.Count > 1)
            .Select(p =>
            {
                var hops = p.Select(h => new TraceHopDto(h.Node.Id, h.Node.Name, h.Node.ItemClass, h.Node.Status, h.Via?.Id,
                    graph.PortName(h.Via?.SourcePortId), graph.PortName(h.Via?.LoadPortId), h.Via?.Status)).ToList();
                var ups = p.Select(h => h.Node).Skip(1).FirstOrDefault(n => n.ItemClass == ItemClasses.Ups);
                return new TracePathDto(p[1].Via!.Feed, hops, ups?.Id, ups?.Name, p.Any(h => h.Via?.Status == ItemStatuses.Planned));
            })
            .OrderBy(p => p.Feed).ToList();
        return new TraceDto(item.Id, item.Name, item.ItemClass, paths);
    }

    /// <summary>Every item the source feeds, and the racks they are in.</summary>
    public async Task<DownstreamDto> DownstreamAsync(long itemId, CancellationToken ct)
    {
        var graph = await PowerGraph.LoadAsync(db, ct);
        if (!graph.Nodes.TryGetValue(itemId, out var source)) throw ApiException.NotFound("Item", itemId);
        var rooms = await db.Locations.AsNoTracking().ToDictionaryAsync(l => l.Id, l => l.Name, ct);
        var below = graph.Below(itemId);
        var losing = graph.LosingPower(itemId, below.Keys);
        var measured = await MeasuredKwAsync(ct);

        var items = below
            .Select(kv => (Node: graph.Nodes[kv.Key], kv.Value.Depth, kv.Value.Feed))
            .OrderBy(x => x.Depth).ThenBy(x => x.Node.Name, StringComparer.OrdinalIgnoreCase)
            .Select(x => new DownstreamItemDto(x.Node.Id, x.Node.Name, x.Node.ItemClass, x.Node.Status, x.Node.CabinetId,
                CabinetName(graph, x.Node.CabinetId), x.Depth, x.Feed, losing.Contains(x.Node.Id), PowerGraph.IsSource(x.Node.ItemClass) ? null : x.Node.BudgetW,
                measured.TryGetValue(x.Node.Id, out var kw) ? kw : null))
            .ToList();

        var racks = items.Where(i => i.CabinetId is not null).GroupBy(i => i.CabinetId!.Value)
            .Select(g =>
            {
                var feeds = graph.FeedsInto(g.Key);
                var through = feeds.Where(f => f.SourceItemId == itemId || below.ContainsKey(f.SourceItemId) && f.LoadItemId != itemId).ToList();
                var lost = feeds.Count > 0 && feeds.All(f => f.SourceItemId == itemId || losing.Contains(f.SourceItemId) || losing.Contains(f.LoadItemId));
                var rack = graph.Nodes[g.Key];
                return new DownstreamRackDto(rack.Id, rack.Name, rack.LocationId, rooms.GetValueOrDefault(rack.LocationId, ""),
                    through.Select(f => f.Feed).Distinct().Order().ToList(), g.Count(), lost);
            })
            .OrderBy(r => r.Name, StringComparer.OrdinalIgnoreCase).ToList();

        var loads = items.Where(i => i.BudgetW is not null).ToList();
        return new DownstreamDto(source.Id, source.Name, source.ItemClass, items, racks,
            loads.Sum(i => i.BudgetW ?? 0), loads.Where(i => i.LosesPower).Sum(i => i.BudgetW ?? 0));
    }

    // =========================================================== warnings
    /// <summary>
    /// Wiring problems: a rack or load whose A and B feeds reach the same UPS; a rack with one feed or none;
    /// a rack PDU with no upstream link; a device that is not plugged in. Items in storage or archived are not checked.
    /// </summary>
    public async Task<List<PowerWarningDto>> WarningsAsync(long? locationId, CancellationToken ct)
    {
        var graph = await PowerGraph.LoadAsync(db, ct);
        var index = await LocationIndex.LoadAsync(db, ct);
        var scope = locationId is { } loc ? index.SelfAndDescendants(loc) : null;
        var contents = graph.Nodes.Values.Where(n => n.CabinetId is not null).ToLookup(n => n.CabinetId!.Value);
        var warnings = new List<PowerWarningDto>();
        var racksOnOneUps = new HashSet<long>();
        var racksWithFeed = new HashSet<long>();

        PowerWarningDto Warn(string kind, PowerGraph.Node n, string message, IEnumerable<long> related) =>
            new(kind, kind == PowerWarningKinds.SameUps ? "critical" : "warning", n.Id, n.Name, n.ItemClass, n.CabinetId,
                CabinetName(graph, n.CabinetId), index.Path(n.LocationId), message, related.ToList());
        string Names(IEnumerable<long> ids) => string.Join(", ", ids.Select(id => graph.Nodes[id].Name).Order(StringComparer.OrdinalIgnoreCase));
        bool Checked(PowerGraph.Node n) => CheckedStatuses.Contains(n.Status) && (scope is null || scope.Contains(n.LocationId));

        foreach (var rack in graph.Nodes.Values.Where(n => n.ItemClass == ItemClasses.Cabinet && Checked(n)))
        {
            var feeds = graph.FeedsInto(rack.Id);
            var letters = feeds.Select(f => f.Feed).Distinct().Order().ToList();
            if (letters.Count > 0) racksWithFeed.Add(rack.Id);
            if (letters.Count == 0)
            {
                var powered = contents[rack.Id].Any(c => CheckedStatuses.Contains(c.Status) && (graph.HasInlet(c.Id) || graph.Upstream(c.Id).Any()));
                if (powered) warnings.Add(Warn(PowerWarningKinds.NoFeed, rack, "No feed", []));
            }
            else if (letters.Count == 1)
            {
                warnings.Add(Warn(PowerWarningKinds.SingleFeed, rack, $"Feed {letters[0]} only", feeds.Select(f => f.SourceItemId).Distinct()));
            }
            else
            {
                var common = graph.UpsAboveFeed(feeds, "A");
                common.IntersectWith(graph.UpsAboveFeed(feeds, "B"));
                if (common.Count > 0)
                {
                    racksOnOneUps.Add(rack.Id);
                    warnings.Add(Warn(PowerWarningKinds.SameUps, rack, $"A and B both on {Names(common)}", common));
                }
            }
        }

        foreach (var pdu in graph.Nodes.Values.Where(n => n.ItemClass == ItemClasses.RackPdu && Checked(n) && !graph.Upstream(n.Id).Any()))
            warnings.Add(Warn(PowerWarningKinds.NoUpstream, pdu, "No upstream link", []));

        // a rack with no feed at all is one warning, not one for each device
        foreach (var load in graph.Nodes.Values.Where(n => !PowerGraph.IsSource(n.ItemClass) && n.CabinetId is { } c && racksWithFeed.Contains(c)
                     && Checked(n) && graph.HasInlet(n.Id) && !graph.Upstream(n.Id).Any()))
            warnings.Add(Warn(PowerWarningKinds.NotConnected, load, "Not connected", []));

        // loads fed A and B whose rack is not already reported
        foreach (var load in graph.Nodes.Values.Where(n => !PowerGraph.IsSource(n.ItemClass) && n.ItemClass != ItemClasses.Cabinet && Checked(n)))
        {
            if (load.CabinetId is { } c && racksOnOneUps.Contains(c)) continue;
            var up = graph.Upstream(load.Id).ToList();
            if (!up.Any(l => l.Feed == "A") || !up.Any(l => l.Feed == "B")) continue;
            var common = graph.UpsAboveFeed(up, "A");
            common.IntersectWith(graph.UpsAboveFeed(up, "B"));
            if (common.Count > 0) warnings.Add(Warn(PowerWarningKinds.SameUps, load, $"A and B both on {Names(common)}", common));
        }

        return warnings
            .OrderBy(w => w.Severity == "critical" ? 0 : 1)
            .ThenBy(w => w.CabinetName ?? w.ItemName, StringComparer.OrdinalIgnoreCase)
            .ThenBy(w => w.ItemName, StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    // =========================================================== rules
    private async Task<PowerGraph> ValidateLinkAsync(PowerLinkWriteDto dto, long? currentId, CancellationToken ct)
    {
        await validator.EnsureValidAsync(dto, ct);
        var all = await PowerGraph.LoadAsync(db, ct);
        var graph = currentId is { } id ? new PowerGraph(all.Nodes.Values, all.Links.Where(l => l.Id != id), all.Ports.Values) : all;

        if (!graph.Nodes.TryGetValue(dto.SourceItemId, out var source))
            throw ApiException.Invalid("sourceItemId", $"Item {dto.SourceItemId} does not exist.");
        if (!graph.Nodes.TryGetValue(dto.LoadItemId, out var load))
            throw ApiException.Invalid("loadItemId", $"Item {dto.LoadItemId} does not exist.");
        if (source.Id == load.Id) throw ApiException.Invalid("loadItemId", "An item cannot feed itself.");
        if (!PowerGraph.IsSource(source.ItemClass))
            throw ApiException.Invalid("sourceItemId", $"{source.Name} cannot feed other items: the source must be a generator, UPS, floor PDU or rack PDU.");
        if (load.ItemClass is ItemClasses.Cabinet or ItemClasses.Generator)
            throw ApiException.Invalid("loadItemId", $"{load.Name} is a {(load.ItemClass == ItemClasses.Cabinet ? "rack" : "generator")} and cannot be fed.");

        if (dto.SourcePortId is { } sp)
        {
            if (!graph.Ports.TryGetValue(sp, out var port) || port.ItemId != source.Id)
                throw ApiException.Invalid("sourcePortId", $"The port is not on {source.Name}.");
            if (port.Kind != "outlet") throw ApiException.Invalid("sourcePortId", $"{port.Name} is an inlet.");
            if (graph.Links.FirstOrDefault(l => l.SourcePortId == sp) is { } taken)
                throw ApiException.Conflict($"{source.Name} {port.Name} already feeds {graph.Nodes[taken.LoadItemId].Name}.");
        }
        if (dto.LoadPortId is { } lp)
        {
            if (!graph.Ports.TryGetValue(lp, out var port) || port.ItemId != load.Id)
                throw ApiException.Invalid("loadPortId", $"The port is not on {load.Name}.");
            if (port.Kind != "inlet") throw ApiException.Invalid("loadPortId", $"{port.Name} is an outlet.");
            if (graph.Links.FirstOrDefault(l => l.LoadPortId == lp) is { } taken)
                throw ApiException.Conflict($"{load.Name} {port.Name} is already fed from {graph.Nodes[taken.SourceItemId].Name}.");
        }
        if (dto.SourcePortId is null && dto.LoadPortId is null
            && graph.Links.Any(l => l.SourceItemId == source.Id && l.LoadItemId == load.Id && l.Feed == dto.Feed))
            throw ApiException.Conflict($"{source.Name} already feeds {load.Name} on feed {dto.Feed}.");
        if (graph.IsUpstreamOf(load.Id, source.Id))
            throw ApiException.Conflict($"{source.Name} is fed from {load.Name}: the link would make a loop.");
        return graph;
    }

    // =========================================================== helpers
    private async Task<HashSet<long>?> ScopeAsync(long? locationId, CancellationToken ct) =>
        locationId is { } loc ? (await LocationIndex.LoadAsync(db, ct)).SelfAndDescendants(loc) : null;

    private static string? CabinetName(PowerGraph graph, long? cabinetId) =>
        cabinetId is { } c && graph.Nodes.TryGetValue(c, out var n) ? n.Name : null;

    private static int PortIndex(PowerGraph graph, long? portId) =>
        portId is { } id && graph.Ports.TryGetValue(id, out var p) ? p.PortIndex : int.MaxValue;

    private static PowerGraph.Link Row(PowerLink l) => new(l.Id, l.SourceItemId, l.SourcePortId, l.LoadItemId, l.LoadPortId, l.Feed, l.Status);

    private static PowerLinkDto ToDto(PowerGraph graph, PowerGraph.Link l)
    {
        var s = graph.Nodes[l.SourceItemId];
        var d = graph.Nodes[l.LoadItemId];
        return new PowerLinkDto(l.Id, s.Id, s.Name, s.ItemClass, l.SourcePortId, graph.PortName(l.SourcePortId),
            d.Id, d.Name, d.ItemClass, l.LoadPortId, graph.PortName(l.LoadPortId), l.Feed, l.Status);
    }

    /// <summary>Live kW of each source from its pdu_kw / ups_output_kw / gen_output_kw point.</summary>
    internal async Task<Dictionary<long, double>> MeasuredKwAsync(CancellationToken ct)
    {
        var points = await db.Points.AsNoTracking().Where(p => p.Enabled && MeasuredKwRoles.Contains(p.Role))
            .Select(p => new { p.Id, p.ItemId, p.LastValue, p.Quality }).ToListAsync(ct);
        var result = new Dictionary<long, double>();
        foreach (var p in points)
        {
            double? value = cache.TryGet(p.Id, out var live)
                ? live.Quality != "bad" ? live.Value : null
                : p.Quality != "bad" ? p.LastValue : null;
            if (value is { } v) result[p.ItemId] = Math.Round(result.GetValueOrDefault(p.ItemId) + v, 2);
        }
        return result;
    }
}
