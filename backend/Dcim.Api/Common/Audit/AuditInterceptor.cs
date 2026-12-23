using System.Globalization;
using Dcim.Api.Common.Security;
using Dcim.Api.Database.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Microsoft.EntityFrameworkCore.Diagnostics;

namespace Dcim.Api.Common.Audit;

/// <summary>
/// Sets created_at / updated_at and writes one audit_log row per changed field
/// (create: every field with a value, update: every modified field, delete: every field's old value).
/// New rows get their database id first, so audit rows are written in a second save.
/// </summary>
public sealed class AuditInterceptor(ICurrentUser currentUser, TimeProvider clock) : SaveChangesInterceptor
{
    private static readonly HashSet<string> Skipped = [nameof(ITimestamped.CreatedAt), nameof(ITimestamped.UpdatedAt)];
    /// <summary>Encrypted device secrets: the log records that they changed, never the ciphertext.</summary>
    private static readonly HashSet<string> Masked = ["Community", "V3AuthSecret", "V3PrivSecret", "PasswordHash"];

    private List<PendingAudit>? _pending;
    private bool _writingAudit;

    public override ValueTask<InterceptionResult<int>> SavingChangesAsync(
        DbContextEventData eventData, InterceptionResult<int> result, CancellationToken cancellationToken = default)
    {
        Collect(eventData.Context);
        return base.SavingChangesAsync(eventData, result, cancellationToken);
    }

    public override InterceptionResult<int> SavingChanges(DbContextEventData eventData, InterceptionResult<int> result)
    {
        Collect(eventData.Context);
        return base.SavingChanges(eventData, result);
    }

    public override async ValueTask<int> SavedChangesAsync(
        SaveChangesCompletedEventData eventData, int result, CancellationToken cancellationToken = default)
    {
        if (AddAuditRows(eventData.Context))
        {
            _writingAudit = true;
            try { await eventData.Context!.SaveChangesAsync(cancellationToken); }
            finally { _writingAudit = false; }
        }
        return await base.SavedChangesAsync(eventData, result, cancellationToken);
    }

    public override int SavedChanges(SaveChangesCompletedEventData eventData, int result)
    {
        if (AddAuditRows(eventData.Context))
        {
            _writingAudit = true;
            try { eventData.Context!.SaveChanges(); }
            finally { _writingAudit = false; }
        }
        return base.SavedChanges(eventData, result);
    }

    public override void SaveChangesFailed(DbContextErrorEventData eventData) => _pending = null;

    public override Task SaveChangesFailedAsync(DbContextErrorEventData eventData, CancellationToken cancellationToken = default)
    {
        _pending = null;
        return Task.CompletedTask;
    }

    private void Collect(DbContext? context)
    {
        if (context is null || _writingAudit) return;
        var now = clock.GetUtcNow().UtcDateTime;
        _pending = [];

        foreach (var entry in context.ChangeTracker.Entries())
        {
            if (entry.Entity is AuditLog || entry.State is EntityState.Detached or EntityState.Unchanged) continue;

            if (entry.Entity is ITimestamped ts)
            {
                if (entry.State == EntityState.Added) ts.CreatedAt = now;
                else if (entry.State == EntityState.Modified) ts.UpdatedAt = now;
            }

            var action = entry.State switch
            {
                EntityState.Added => "create",
                EntityState.Modified => "update",
                EntityState.Deleted => "delete",
                _ => null,
            };
            if (action is null) continue;

            // A secret setting (SMTP password, SMS key): the log shows that it changed, not the stored text.
            var secretSetting = entry.Entity is Setting { Key: var settingKey } && Modules.Admin.SettingCatalog.LooksSecret(settingKey);
            string? Shown(string property, object? value) =>
                secretSetting && property == nameof(Setting.Value) && value is not null ? "***" : Show(property, value);

            var fields = new List<(string Field, string? Old, string? New)>();
            foreach (var p in entry.Properties)
            {
                if (p.Metadata.IsPrimaryKey() || Skipped.Contains(p.Metadata.Name)) continue;
                switch (entry.State)
                {
                    case EntityState.Added when p.CurrentValue is not null:
                        fields.Add((p.Metadata.GetColumnName(), null, Shown(p.Metadata.Name, p.CurrentValue)));
                        break;
                    case EntityState.Modified when p.IsModified && !Equals(p.OriginalValue, p.CurrentValue):
                        fields.Add((p.Metadata.GetColumnName(), Shown(p.Metadata.Name, p.OriginalValue), Shown(p.Metadata.Name, p.CurrentValue)));
                        break;
                    case EntityState.Deleted when p.OriginalValue is not null:
                        fields.Add((p.Metadata.GetColumnName(), Shown(p.Metadata.Name, p.OriginalValue), null));
                        break;
                }
            }
            if (fields.Count > 0 || entry.State == EntityState.Deleted)
                _pending.Add(new PendingAudit(entry, action, entry.Metadata.GetTableName() ?? entry.Metadata.ClrType.Name, fields, now));
        }
    }

    private bool AddAuditRows(DbContext? context)
    {
        if (context is null || _writingAudit || _pending is not { Count: > 0 } pending) return false;
        _pending = null;

        var username = currentUser.Username;
        var userId = currentUser.UserId;
        var ip = currentUser.Ip;
        foreach (var a in pending)
        {
            var key = a.Entry.Metadata.FindPrimaryKey();
            var entityId = key is null ? null
                : string.Join(",", key.Properties.Select(p => Format(a.Entry.Property(p.Name).CurrentValue ?? a.Entry.Property(p.Name).OriginalValue)));

            var rows = a.Fields.Count > 0 ? a.Fields : [(Field: (string)null!, Old: (string?)null, New: (string?)null)];
            foreach (var (field, oldValue, newValue) in rows)
                context.Add(new AuditLog
                {
                    Ts = a.Ts, UserId = userId, Username = username, EntityType = a.Table, EntityId = entityId,
                    Action = a.Action, Field = field, OldValue = oldValue, NewValue = newValue, Ip = ip,
                });
        }
        return true;
    }

    private static string? Show(string property, object? value) =>
        Masked.Contains(property) && value is not null ? "***" : Format(value);

    private static string? Format(object? value) => value switch
    {
        null => null,
        DateTime dt => dt.ToString("O", CultureInfo.InvariantCulture),
        DateOnly d => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        string[] arr => string.Join(",", arr),
        int[] arr => string.Join(",", arr),
        IFormattable f => f.ToString(null, CultureInfo.InvariantCulture),
        _ => value.ToString(),
    };

    private sealed record PendingAudit(
        EntityEntry Entry, string Action, string Table, List<(string Field, string? Old, string? New)> Fields, DateTime Ts);
}
