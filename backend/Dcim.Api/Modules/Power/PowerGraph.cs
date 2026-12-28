using Dcim.Api.Database;
using Dcim.Api.Database.Entities;
using Microsoft.EntityFrameworkCore;

namespace Dcim.Api.Modules.Power;

/// <summary>
/// The power chain in memory: every item (id, class, cabinet, budget) and every link.
/// A site has hundreds of items and links, so trace, downstream, tree and warnings are walks over this graph.
/// </summary>
public sealed class PowerGraph
{
    /// <summary>Classes that can feed other items.</summary>
    public static readonly HashSet<string> SourceClasses = [ItemClasses.Generator, ItemClasses.Ups, ItemClasses.FloorPdu, ItemClasses.RackPdu];

    public sealed record Node(long Id, string Name, string ItemClass, string Status, long LocationId, long? CabinetId, double? BudgetW);
    public sealed record Link(long Id, long SourceItemId, long? SourcePortId, long LoadItemId, long? LoadPortId, string Feed, string Status);
    public sealed record Port(long Id, long ItemId, string Name, int PortIndex, string Kind);

    public IReadOnlyDictionary<long, Node> Nodes { get; }
    public IReadOnlyList<Link> Links { get; }
    public IReadOnlyDictionary<long, Port> Ports { get; }
    private readonly ILookup<long, Link> _up;     // load → links feeding it
    private readonly ILookup<long, Link> _down;   // source → links it feeds
    private readonly HashSet<long> _withInlet;
    private readonly Dictionary<long, HashSet<long>> _upsMemo = [];

    public PowerGraph(IEnumerable<Node> nodes, IEnumerable<Link> links, IEnumerable<Port> ports)
    {
        Nodes = nodes.ToDictionary(n => n.Id);
        Links = links.Where(l => Nodes.ContainsKey(l.SourceItemId) && Nodes.ContainsKey(l.LoadItemId)).ToList();
        Ports = ports.ToDictionary(p => p.Id);
        _withInlet = Ports.Values.Where(p => p.Kind == "inlet").Select(p => p.ItemId).ToHashSet();
        _up = Links.ToLookup(l => l.LoadItemId);
        _down = Links.ToLookup(l => l.SourceItemId);
    }

    public static async Task<PowerGraph> LoadAsync(DcimDbContext db, CancellationToken ct)
    {
        var nodes = await (from i in db.Items.AsNoTracking()
                           join m0 in db.Models on i.ModelId equals m0.Id into mj
                           from m in mj.DefaultIfEmpty()
                           select new Node(i.Id, i.Name, i.ItemClass, i.Status, i.LocationId, i.CabinetId, i.BudgetedW ?? m.TypicalW ?? m.NameplateW))
            .ToListAsync(ct);
        var links = await db.PowerLinks.AsNoTracking()
            .Select(l => new Link(l.Id, l.SourceItemId, l.SourcePortId, l.LoadItemId, l.LoadPortId, l.Feed, l.Status)).ToListAsync(ct);
        var ports = await db.PowerPorts.AsNoTracking().Select(p => new Port(p.Id, p.ItemId, p.Name, p.PortIndex, p.Kind)).ToListAsync(ct);
        return new PowerGraph(nodes, links, ports);
    }

    public IEnumerable<Link> Upstream(long itemId) => _up[itemId];
    public IEnumerable<Link> Downstream(long itemId) => _down[itemId];
    public bool HasInlet(long itemId) => _withInlet.Contains(itemId);
    public string? PortName(long? portId) => portId is { } id && Ports.TryGetValue(id, out var p) ? p.Name : null;
    public static bool IsSource(string itemClass) => SourceClasses.Contains(itemClass);

    /// <summary>True when <paramref name="target"/> is <paramref name="from"/> or somewhere above it (a link from target… would close a loop).</summary>
    public bool IsUpstreamOf(long target, long from)
    {
        var seen = new HashSet<long>();
        var stack = new Stack<long>([from]);
        while (stack.Count > 0)
        {
            var cur = stack.Pop();
            if (cur == target) return true;
            if (!seen.Add(cur)) continue;
            foreach (var l in _up[cur]) stack.Push(l.SourceItemId);
        }
        return false;
    }

    /// <summary>Every path from the item up to an item with no upstream link (one path per way up).</summary>
    public List<List<(Node Node, Link? Via)>> PathsUp(long itemId)
    {
        var result = new List<List<(Node, Link?)>>();
        if (!Nodes.TryGetValue(itemId, out var start)) return result;
        var path = new List<(Node, Link?)> { (start, null) };
        var onPath = new HashSet<long> { itemId };
        Walk(itemId);
        return result;

        void Walk(long cur)
        {
            var ups = _up[cur].OrderBy(l => l.Feed).ThenBy(l => l.Id).ToList();
            if (ups.Count == 0 || path.Count > 32)
            {
                result.Add([.. path]);
                return;
            }
            foreach (var l in ups)
            {
                if (!onPath.Add(l.SourceItemId)) continue;   // a loop in bad data: stop there
                path.Add((Nodes[l.SourceItemId], l));
                Walk(l.SourceItemId);
                path.RemoveAt(path.Count - 1);
                onPath.Remove(l.SourceItemId);
            }
        }
    }

    /// <summary>The UPSs an item's power passes through (the nearest UPS on each way up).</summary>
    public HashSet<long> UpsAbove(long itemId) => UpsAbove(itemId, []);

    private HashSet<long> UpsAbove(long itemId, HashSet<long> visiting)
    {
        if (_upsMemo.TryGetValue(itemId, out var memo)) return memo;
        var result = new HashSet<long>();
        if (!visiting.Add(itemId)) return result;
        foreach (var l in _up[itemId])
        {
            if (Nodes[l.SourceItemId].ItemClass == ItemClasses.Ups) result.Add(l.SourceItemId);
            else result.UnionWith(UpsAbove(l.SourceItemId, visiting));
        }
        visiting.Remove(itemId);
        _upsMemo[itemId] = result;
        return result;
    }

    /// <summary>UPSs above the item through the links of one feed only.</summary>
    public HashSet<long> UpsAboveFeed(IEnumerable<Link> links, string feed)
    {
        var result = new HashSet<long>();
        foreach (var l in links.Where(l => l.Feed == feed))
        {
            if (Nodes[l.SourceItemId].ItemClass == ItemClasses.Ups) result.Add(l.SourceItemId);
            else result.UnionWith(UpsAbove(l.SourceItemId));
        }
        return result;
    }

    /// <summary>Every item below the source with its depth and the feed of the first link it was reached by.</summary>
    public Dictionary<long, (int Depth, string Feed)> Below(long sourceId)
    {
        var result = new Dictionary<long, (int, string)>();
        var queue = new Queue<(long Id, int Depth)>([(sourceId, 0)]);
        while (queue.Count > 0)
        {
            var (cur, depth) = queue.Dequeue();
            foreach (var l in _down[cur].OrderBy(l => l.Feed).ThenBy(l => l.Id))
            {
                if (l.LoadItemId == sourceId || result.ContainsKey(l.LoadItemId)) continue;
                result[l.LoadItemId] = (depth + 1, l.Feed);
                queue.Enqueue((l.LoadItemId, depth + 1));
            }
        }
        return result;
    }

    /// <summary>Items below the source whose every way up passes through it.</summary>
    public HashSet<long> LosingPower(long sourceId, IReadOnlyCollection<long> below)
    {
        var memo = new Dictionary<long, bool>();
        var set = below.ToHashSet();
        return set.Where(id => Loses(id, [])).ToHashSet();

        bool Loses(long id, HashSet<long> visiting)
        {
            if (id == sourceId) return true;
            if (!set.Contains(id)) return false;
            if (memo.TryGetValue(id, out var m)) return m;
            if (!visiting.Add(id)) return true;
            var ups = _up[id].ToList();
            var r = ups.Count > 0 && ups.All(l => Loses(l.SourceItemId, visiting));
            visiting.Remove(id);
            memo[id] = r;
            return r;
        }
    }

    /// <summary>Links into a rack from outside it (the rack's feeds).</summary>
    public List<Link> FeedsInto(long cabinetId) =>
        Links.Where(l => Nodes[l.LoadItemId].CabinetId == cabinetId && Nodes[l.SourceItemId].CabinetId != cabinetId).ToList();
}
