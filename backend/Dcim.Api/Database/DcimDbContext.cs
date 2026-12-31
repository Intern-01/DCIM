using System.Text;
using Dcim.Api.Database.Entities;
using Microsoft.EntityFrameworkCore;

namespace Dcim.Api.Database;

/// <summary>
/// EF Core mapping over the schema in DcimDb_pg.sql (no migrations). Table names come from
/// [Table] attributes; every column name is the snake_case form of the property name.
/// </summary>
public class DcimDbContext(DbContextOptions<DcimDbContext> options) : DbContext(options)
{
    public DbSet<Location> Locations => Set<Location>();
    public DbSet<User> Users => Set<User>();
    public DbSet<UserLocationScope> UserLocationScopes => Set<UserLocationScope>();
    public DbSet<Row> Rows => Set<Row>();
    public DbSet<FloorPlan> FloorPlans => Set<FloorPlan>();
    public DbSet<FloorArea> FloorAreas => Set<FloorArea>();
    public DbSet<Make> Makes => Set<Make>();
    public DbSet<ItemModel> Models => Set<ItemModel>();
    public DbSet<ModelPointTemplate> ModelPointTemplates => Set<ModelPointTemplate>();
    public DbSet<ModelPowerPortTemplate> ModelPowerPortTemplates => Set<ModelPowerPortTemplate>();
    public DbSet<Item> Items => Set<Item>();
    public DbSet<CabinetDetail> CabinetDetails => Set<CabinetDetail>();
    public DbSet<PowerEquipmentDetail> PowerEquipmentDetails => Set<PowerEquipmentDetail>();
    public DbSet<PowerPort> PowerPorts => Set<PowerPort>();
    public DbSet<PowerLink> PowerLinks => Set<PowerLink>();
    public DbSet<Reservation> Reservations => Set<Reservation>();
    public DbSet<Attachment> Attachments => Set<Attachment>();
    public DbSet<CustomFieldDef> CustomFieldDefs => Set<CustomFieldDef>();
    public DbSet<Picklist> Picklists => Set<Picklist>();
    public DbSet<RequiredField> RequiredFields => Set<RequiredField>();
    public DbSet<DeviceConnection> DeviceConnections => Set<DeviceConnection>();
    public DbSet<Point> Points => Set<Point>();
    public DbSet<AlarmRule> AlarmRules => Set<AlarmRule>();
    public DbSet<Alarm> Alarms => Set<Alarm>();
    public DbSet<NotificationRecipient> NotificationRecipients => Set<NotificationRecipient>();
    public DbSet<Setting> Settings => Set<Setting>();
    public DbSet<AuditLog> AuditLogs => Set<AuditLog>();

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.Entity<Item>().Property(x => x.CustomFields).HasColumnType("jsonb");
        b.Entity<CustomFieldDef>().Property(x => x.Options).HasColumnType("jsonb");
        b.Entity<FloorArea>().Property(x => x.Doors).HasColumnType("jsonb");
        b.Entity<FloorArea>().Property(x => x.Fittings).HasColumnType("jsonb");

        foreach (var entity in b.Model.GetEntityTypes())
            foreach (var property in entity.GetProperties())
                property.SetColumnName(ToSnakeCase(property.Name));
    }

    /// <summary>UPosition → u_position, V3AuthSecret → v3_auth_secret, AreaM2 → area_m2.</summary>
    public static string ToSnakeCase(string name)
    {
        var sb = new StringBuilder(name.Length + 8);
        for (var i = 0; i < name.Length; i++)
        {
            var c = name[i];
            if (char.IsUpper(c))
            {
                var prev = i > 0 ? name[i - 1] : '\0';
                var next = i + 1 < name.Length ? name[i + 1] : '\0';
                if (i > 0 && (char.IsLower(prev) || char.IsDigit(prev) || (char.IsUpper(prev) && char.IsLower(next))))
                    sb.Append('_');
                sb.Append(char.ToLowerInvariant(c));
            }
            else sb.Append(c);
        }
        return sb.ToString();
    }
}
