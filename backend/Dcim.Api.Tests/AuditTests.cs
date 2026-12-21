using Dcim.Api.Database.Entities;
using Microsoft.EntityFrameworkCore;

namespace Dcim.Api.Tests;

[Collection(ApiCollection.Name)]
public class AuditTests(DcimApiFactory factory)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static async Task<Location> NewRoomAsync(Dcim.Api.Database.DcimDbContext db)
    {
        var room = new Location { Code = "R" + Guid.NewGuid().ToString("N")[..6], Name = "Room " + Guid.NewGuid().ToString("N")[..8], Level = "room", SpaceType = "white", CanContainAssets = true };
        db.Locations.Add(room);
        await db.SaveChangesAsync(Ct);
        return room;
    }

    [Fact]
    public async Task Creating_an_item_writes_one_audit_row_per_field_with_its_new_id()
    {
        var (scope, db) = factory.NewDb();
        using var _ = scope;
        var room = await NewRoomAsync(db);

        var item = new Item { Name = "SRV-T-01", ItemClass = ItemClasses.Server, LocationId = room.Id, SerialNo = "SN123" };
        db.Items.Add(item);
        await db.SaveChangesAsync(Ct);

        Assert.True(item.Id > 0);
        Assert.NotEqual(default, item.CreatedAt);
        var rows = await db.AuditLogs.Where(a => a.EntityType == "items" && a.EntityId == item.Id.ToString()).ToListAsync(Ct);
        Assert.All(rows, r => Assert.Equal("create", r.Action));
        Assert.All(rows, r => Assert.Equal("system", r.Username));
        Assert.Contains(rows, r => r.Field == "name" && r.NewValue == "SRV-T-01" && r.OldValue == null);
        Assert.Contains(rows, r => r.Field == "serial_no" && r.NewValue == "SN123");
        Assert.Contains(rows, r => r.Field == "location_id" && r.NewValue == room.Id.ToString());
        Assert.DoesNotContain(rows, r => r.Field is "id" or "created_at" or "updated_at" or "alias");
    }

    [Fact]
    public async Task Updating_an_item_writes_only_the_changed_fields_with_old_and_new_values()
    {
        var (scope, db) = factory.NewDb();
        using var _ = scope;
        var room = await NewRoomAsync(db);
        var item = new Item { Name = "SRV-T-02", ItemClass = ItemClasses.Server, LocationId = room.Id, Status = ItemStatuses.Planned };
        db.Items.Add(item);
        await db.SaveChangesAsync(Ct);

        item.Status = ItemStatuses.Installed;
        item.Hostname = "srv-t-02.local";
        await db.SaveChangesAsync(Ct);

        var updates = await db.AuditLogs
            .Where(a => a.EntityType == "items" && a.EntityId == item.Id.ToString() && a.Action == "update")
            .OrderBy(a => a.Field).ToListAsync(Ct);
        Assert.Equal(["hostname", "status"], updates.Select(u => u.Field));
        Assert.Equal(("planned", "installed"), (updates[1].OldValue, updates[1].NewValue));
        Assert.Equal((null, "srv-t-02.local"), (updates[0].OldValue, updates[0].NewValue));
        Assert.NotNull(item.UpdatedAt);
    }

    [Fact]
    public async Task Deleting_an_item_writes_delete_rows_with_old_values()
    {
        var (scope, db) = factory.NewDb();
        using var _ = scope;
        var room = await NewRoomAsync(db);
        var item = new Item { Name = "SRV-T-03", ItemClass = ItemClasses.Server, LocationId = room.Id };
        db.Items.Add(item);
        await db.SaveChangesAsync(Ct);
        var id = item.Id.ToString();

        db.Items.Remove(item);
        await db.SaveChangesAsync(Ct);

        var deletes = await db.AuditLogs.Where(a => a.EntityType == "items" && a.EntityId == id && a.Action == "delete").ToListAsync(Ct);
        Assert.Contains(deletes, d => d.Field == "name" && d.OldValue == "SRV-T-03" && d.NewValue == null);
    }

    [Fact]
    public async Task Saving_with_no_changes_writes_no_audit_rows()
    {
        var (scope, db) = factory.NewDb();
        using var _ = scope;
        var before = await db.AuditLogs.CountAsync(Ct);
        await db.SaveChangesAsync(Ct);
        Assert.Equal(before, await db.AuditLogs.CountAsync(Ct));
    }
}
