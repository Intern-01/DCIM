namespace Dcim.Api.Modules.Power;

/// <summary>A power link with both ends named.</summary>
public sealed record PowerLinkDto(
    long Id,
    long SourceItemId, string SourceItemName, string SourceItemClass, long? SourcePortId, string? SourcePortName,
    long LoadItemId, string LoadItemName, string LoadItemClass, long? LoadPortId, string? LoadPortName,
    string Feed, string Status);

/// <summary>Source outlet → load inlet. Ports are optional (a whip with no port records).</summary>
public sealed record PowerLinkWriteDto(long SourceItemId, long? SourcePortId, long LoadItemId, long? LoadPortId, string Feed = "A", string Status = "installed");

/// <summary>A power port and what is plugged into it.</summary>
public sealed record PowerPortUseDto(
    long Id, string Name, int PortIndex, string Kind, string? Connector, double? BudgetedW,
    long? LinkId, long? OtherItemId, string? OtherItemName, string? OtherPortName, string? Feed, string? LinkStatus);

/// <summary>An item that can feed others (generator, UPS, floor PDU, rack PDU), with its free outlets.</summary>
public sealed record PowerSourceDto(long Id, string Name, string ItemClass, string Status, long? CabinetId, string? CabinetName,
    string LocationPath, int Outlets, int FreeOutlets);

// ---------------------------------------------------------------- trace
/// <summary>One hop of a trace. The link fields describe how the previous hop is plugged into this one (null on the first hop).</summary>
public sealed record TraceHopDto(long ItemId, string Name, string ItemClass, string Status,
    long? LinkId, string? SourcePortName, string? LoadPortName, string? LinkStatus);

/// <summary>One path from the item up to the top of the chain; Feed is the item's own feed (A/B).</summary>
public sealed record TracePathDto(string Feed, List<TraceHopDto> Hops, long? UpsId, string? UpsName, bool Planned);

public sealed record TraceDto(long ItemId, string Name, string ItemClass, List<TracePathDto> Paths);

// ---------------------------------------------------------------- downstream
/// <summary>An item fed by the source, directly or not. LosesPower: every feed of this item passes through the source.</summary>
public sealed record DownstreamItemDto(long ItemId, string Name, string ItemClass, string Status, long? CabinetId, string? CabinetName,
    int Depth, string Feed, bool LosesPower, double? BudgetW);

/// <summary>A rack with at least one fed item. LosesPower: every feed into the rack passes through the source.</summary>
public sealed record DownstreamRackDto(long CabinetId, string Name, long LocationId, string LocationName, List<string> Feeds, int Items, bool LosesPower);

public sealed record DownstreamDto(long ItemId, string Name, string ItemClass, List<DownstreamItemDto> Items, List<DownstreamRackDto> Racks,
    double BudgetW, double BudgetLostW);

// ---------------------------------------------------------------- tree
/// <summary>
/// Node of the power tree. Link fields: how this node is plugged into its parent (null on a root).
/// BudgetW: budget of every load below (each load counted once, at full budget on each feed).
/// </summary>
public sealed record PowerTreeNodeDto(
    long ItemId, string Name, string ItemClass, string Status, long? CabinetId, string? CabinetName,
    long? LinkId, string? Feed, string? LinkStatus, string? SourcePortName, string? LoadPortName,
    double? BudgetW, double? CapacityKw, double? MeasuredKw, int Loads, List<PowerTreeNodeDto> Children);

public sealed record PowerTreeDto(List<PowerTreeNodeDto> Roots, int Links);

// ---------------------------------------------------------------- warnings
public static class PowerWarningKinds
{
    /// <summary>A and B feeds of a rack or a load trace to the same UPS.</summary>
    public const string SameUps = "same_ups";
    /// <summary>A rack fed by one feed only.</summary>
    public const string SingleFeed = "single_feed";
    /// <summary>An installed rack with powered contents and no feed.</summary>
    public const string NoFeed = "no_feed";
    /// <summary>A rack PDU with no upstream link.</summary>
    public const string NoUpstream = "no_upstream";
}

public sealed record PowerWarningDto(string Kind, string Severity, long ItemId, string ItemName, string ItemClass,
    long? CabinetId, string? CabinetName, string LocationPath, string Message, List<long> RelatedItemIds);
