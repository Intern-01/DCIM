namespace Dcim.Api.Database.Entities;

/// <summary>Created/updated timestamps; set by <see cref="Common.Audit.AuditInterceptor"/>.</summary>
public interface ITimestamped
{
    DateTime CreatedAt { get; set; }
    DateTime? UpdatedAt { get; set; }
}

/// <summary>Base for tables with a bigint identity key.</summary>
public abstract class Entity : ITimestamped
{
    public long Id { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }
}

/// <summary>Allowed values of the text enum columns (mirrors the CHECK constraints in DcimDb_pg.sql).</summary>
public static class ItemClasses
{
    public const string Cabinet = "cabinet", Server = "server", Network = "network", Storage = "storage",
        RackPdu = "rack_pdu", FloorPdu = "floor_pdu", Ups = "ups", Generator = "generator", Crac = "crac",
        Sensor = "sensor", Passive = "passive";

    public static readonly string[] All =
        [Cabinet, Server, Network, Storage, RackPdu, FloorPdu, Ups, Generator, Crac, Sensor, Passive];
}

public static class ItemStatuses
{
    public const string Planned = "planned", Installed = "installed", PoweredOff = "powered_off",
        Storage = "storage", Archived = "archived";

    public static readonly string[] All = [Planned, Installed, PoweredOff, Storage, Archived];
}
