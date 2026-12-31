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
    long? LinkId, long? OtherItemId, string? OtherItemName, string? OtherPortName, string? Feed, string? LinkStatus,
    long? OtherCabinetId, string? OtherCabinetName, double? OtherMeasuredKw);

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
/// <summary>An item fed by the source, directly or not. LosesPower: every feed of this item passes through the source. MeasuredKw: what a UPS or PDU delivers now.</summary>
public sealed record DownstreamItemDto(long ItemId, string Name, string ItemClass, string Status, long? CabinetId, string? CabinetName,
    int Depth, string Feed, bool LosesPower, double? BudgetW, double? MeasuredKw);

/// <summary>A rack with at least one fed item. LosesPower: every feed into the rack passes through the source.</summary>
public sealed record DownstreamRackDto(long CabinetId, string Name, long LocationId, string LocationName, List<string> Feeds, int Items, bool LosesPower);

public sealed record DownstreamDto(long ItemId, string Name, string ItemClass, List<DownstreamItemDto> Items, List<DownstreamRackDto> Racks,
    double BudgetW, double BudgetLostW);

// ---------------------------------------------------------------- path
/// <summary>A generator, UPS, floor PDU or rack on the way of the power. Side: up = it feeds the item, down = the item feeds it. Feeds: A, B or both.</summary>
public sealed record PowerPathNodeDto(long ItemId, string Name, string ItemClass, string Side, List<string> Feeds);

/// <summary>One run between two of them, from the source to what it feeds. What is inside a rack counts as the rack.</summary>
public sealed record PowerPathLineDto(long FromId, long ToId, string Feed);

/// <summary>The way of the power to an item and on from it, for the lines on the floor map.</summary>
public sealed record PowerPathDto(long ItemId, string Name, string ItemClass, List<PowerPathNodeDto> Nodes, List<PowerPathLineDto> Lines);

// ---------------------------------------------------------------- chain
/// <summary>
/// A generator, UPS or floor PDU, in tree order (Depth, Parent). OtherFailsKw: what it carries when the other feed of its racks is off
/// (null for a generator, or when a rack is not measured). Limit: its kW, or its kVA when it has no kW.
/// </summary>
public sealed record PowerChainNodeDto(long ItemId, string Name, string ItemClass, string Status, int Depth, long? ParentId, string? ParentName,
    double? MeasuredKw, double? OtherFailsKw, double? Limit, string LimitUnit, int Outlets, int FreeOutlets);

// ---------------------------------------------------------------- racks
/// <summary>A rack and what feeds it on A and B (null = nothing). NotPlugged: devices with no feed at all.</summary>
public sealed record RackFeedsDto(long Id, string Name, string Status, string Room, int Pdus, string? FeedA, string? FeedB, int NotPlugged);

/// <summary>One step of the way down to the rack; Port is the outlet that feeds the next one.</summary>
public sealed record RackHopDto(long ItemId, string Name, string ItemClass, string? Port);
public sealed record RackOutletDto(long Id, string Name);
/// <summary>A rack PDU with its side and every way the power comes to it, from the top down. Source and breaker: what it is plugged into (null = nothing).</summary>
public sealed record RackFeedDto(string Feed, long PduId, string PduName, string Status, double? MeasuredKw, long? SourceId, string? SourceName, long? BreakerId, string? Breaker,
    List<List<RackHopDto>> Paths, List<RackOutletDto> FreeOutlets);
/// <summary>A power supply of a device and what it is plugged into.</summary>
public sealed record RackSupplyDto(long? InletId, string? Inlet, string Feed, long? LinkId, long? SourceId, string? SourceName, long? OutletId, string? Outlet, string? LinkStatus);
public sealed record RackDeviceDto(long Id, string Name, string ItemClass, string Status, List<RackSupplyDto> Supplies);
/// <summary>SharedUps: UPSs that both feeds hang on (should be none).</summary>
public sealed record RackPowerDto(long Id, string Name, string Status, string LocationPath, List<RackFeedDto> Feeds, List<RackDeviceDto> Devices, List<string> SharedUps);

/// <summary>Changes to one rack, saved together. Only what changes is listed.</summary>
public sealed record SaveRackDto(List<SaveFeedDto>? Feeds, List<SaveSupplyDto>? Supplies);
/// <summary>A rack PDU and the breaker it goes to (no source = unplugged).</summary>
public sealed record SaveFeedDto(long PduId, long? SourceId, long? BreakerId);
/// <summary>A power supply, by its inlet (or its link, when it has no port record), and the outlet it goes to (none = unplugged).</summary>
public sealed record SaveSupplyDto(long DeviceId, long? InletId, long? LinkId, long? OutletId);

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
    /// <summary>A device in a rack that has power, not plugged into anything.</summary>
    public const string NotConnected = "not_connected";
}

public sealed record PowerWarningDto(string Kind, string Severity, long ItemId, string ItemName, string ItemClass,
    long? CabinetId, string? CabinetName, string LocationPath, string Message, List<long> RelatedItemIds);
