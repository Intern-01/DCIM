using Dcim.Api.Database;
using Microsoft.EntityFrameworkCore;

namespace Dcim.Api.Common;

/// <summary>
/// The whole location tree in memory (a site has tens of locations, not thousands):
/// full paths like "KL1 › Building A › Level 1 › Data Hall 1" and descendant lookups.
/// </summary>
public sealed class LocationIndex
{
    private readonly Dictionary<long, (string Name, long? ParentId, string Level)> _byId;
    private readonly ILookup<long?, long> _children;

    private LocationIndex(Dictionary<long, (string, long?, string)> byId)
    {
        _byId = byId;
        _children = byId.ToLookup(kv => kv.Value.Item2, kv => kv.Key);
    }

    public static async Task<LocationIndex> LoadAsync(DcimDbContext db, CancellationToken ct = default)
    {
        var rows = await db.Locations.AsNoTracking().Select(l => new { l.Id, l.Name, l.ParentId, l.Level }).ToListAsync(ct);
        return new LocationIndex(rows.ToDictionary(r => r.Id, r => (r.Name, r.ParentId, r.Level)));
    }

    public bool Exists(long id) => _byId.ContainsKey(id);

    public string Path(long? id)
    {
        if (id is null || !_byId.ContainsKey(id.Value)) return "";
        var parts = new List<string>();
        var seen = new HashSet<long>();
        for (long? cur = id; cur is { } c && _byId.TryGetValue(c, out var n) && seen.Add(c); cur = n.ParentId)
            parts.Add(n.Name);
        parts.Reverse();
        return string.Join(" › ", parts);
    }

    /// <summary>The location itself plus every location below it.</summary>
    public HashSet<long> SelfAndDescendants(long id)
    {
        var result = new HashSet<long> { id };
        var stack = new Stack<long>([id]);
        while (stack.Count > 0)
            foreach (var child in _children[stack.Pop()])
                if (result.Add(child)) stack.Push(child);
        return result;
    }
}
