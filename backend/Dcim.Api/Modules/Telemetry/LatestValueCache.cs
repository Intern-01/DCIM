using System.Collections.Concurrent;

namespace Dcim.Api.Modules.Telemetry;

public sealed record LatestValue(long PointId, long ItemId, string Role, double? Value, string? Text, DateTime? Ts, string Quality);

/// <summary>Latest value of every point, kept in memory by the poller so reads never touch the database.</summary>
public sealed class LatestValueCache
{
    private readonly ConcurrentDictionary<long, LatestValue> _values = new();

    public void Set(LatestValue value) => _values[value.PointId] = value;

    public void Remove(long pointId) => _values.TryRemove(pointId, out _);

    public bool TryGet(long pointId, out LatestValue value) => _values.TryGetValue(pointId, out value!);

    public IReadOnlyCollection<LatestValue> All => [.. _values.Values];

    public IEnumerable<LatestValue> ForItems(IReadOnlySet<long> itemIds) => _values.Values.Where(v => itemIds.Contains(v.ItemId));

    public int Count => _values.Count;
}
