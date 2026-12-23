using Dcim.Api.Common.Errors;
using Dcim.Api.Database;
using Dcim.Api.Database.Entities;
using Dcim.Api.Modules.Collection.Drivers;
using Dcim.Api.Modules.Telemetry;
using FluentValidation;
using Microsoft.EntityFrameworkCore;

namespace Dcim.Api.Modules.Collection;

public sealed class DeviceService(
    DcimDbContext db, DeviceSecrets secrets, DeviceReader reader, LatestValueCache cache,
    IValidator<DeviceWriteDto> deviceValidator, IValidator<PointWriteDto> pointValidator, Dcim.Api.Modules.Alarms.AlarmService alarmRules,
    Dcim.Api.Common.Security.LocationScope scope)
{
    // ---- devices ----
    public async Task<List<DeviceDto>> ListAsync(long? itemId, long? cabinetId, string? protocol, string? status, CancellationToken ct)
    {
        var q = db.DeviceConnections.AsNoTracking();
        if (itemId is not null) q = q.Where(d => d.ItemId == itemId);
        if (cabinetId is not null) q = q.Where(d => db.Items.Any(i => i.Id == d.ItemId && i.CabinetId == cabinetId));
        if (!string.IsNullOrEmpty(protocol)) q = q.Where(d => d.Protocol == protocol);
        if (!string.IsNullOrEmpty(status)) q = q.Where(d => d.CommStatus == status);
        q = await VisibleAsync(q, ct);
        return [.. (await Project(q).ToListAsync(ct)).OrderBy(d => d.ItemName, StringComparer.OrdinalIgnoreCase).ThenBy(d => d.Id)];
    }

    public async Task<DeviceSummaryDto> SummaryAsync(CancellationToken ct)
    {
        var q = await VisibleAsync(db.DeviceConnections.AsNoTracking().Where(d => d.Enabled), ct);
        return new DeviceSummaryDto(await q.CountAsync(ct), await q.CountAsync(d => d.CommStatus == "online", ct));
    }

    /// <summary>Only the devices in the locations this user may see.</summary>
    private async Task<IQueryable<DeviceConnection>> VisibleAsync(IQueryable<DeviceConnection> q, CancellationToken ct)
    {
        if (await scope.AllowedAsync(ct) is not { } allowed) return q;
        var visible = allowed.ToList();
        return q.Where(d => db.Items.Any(i => i.Id == d.ItemId && visible.Contains(i.LocationId)));
    }

    public async Task<DeviceDto> GetAsync(long id, CancellationToken ct) =>
        await Project(db.DeviceConnections.AsNoTracking().Where(d => d.Id == id)).FirstOrDefaultAsync(ct)
        ?? throw ApiException.NotFound("Device", id);

    private IQueryable<DeviceDto> Project(IQueryable<DeviceConnection> q) =>
        from d in q
        join i in db.Items on d.ItemId equals i.Id
        select new DeviceDto(d.Id, d.ItemId, i.Name, i.ItemClass, d.Protocol, d.Host, d.Port,
            d.SnmpVersion, d.Community != null, d.V3User, d.V3AuthProto, d.V3AuthSecret != null, d.V3PrivProto, d.V3PrivSecret != null,
            d.ModbusUnitId, d.BacnetDeviceInstance, d.PollIntervalS, d.TimeoutMs, d.Retries, d.Enabled,
            d.CommStatus, d.LastSuccessAt, d.LastError, db.Points.Count(p => p.DeviceConnectionId == d.Id));

    public async Task<DeviceDto> CreateAsync(DeviceWriteDto dto, bool applyTemplate, int? index, CancellationToken ct)
    {
        await ValidateDeviceAsync(dto, ct);
        var withReadings = false;
        if (applyTemplate)
        {
            var template = await TemplateAsync(dto.ItemId, ct);
            withReadings = template.Protocols.Contains(dto.Protocol);
            if (withReadings && template.NeedsIndex && index is null) throw ApiException.Invalid("index", "Enter the number of this device ({n}).");
        }
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var device = new DeviceConnection();
        Apply(device, dto);
        db.DeviceConnections.Add(device);
        await db.SaveChangesAsync(ct);
        if (withReadings) await ApplyTemplateAsync(device.Id, index, ct);
        await tx.CommitAsync(ct);
        return await GetAsync(device.Id, ct);
    }

    /// <summary>The readings of the item's model: their names, whether they need {n}, and the protocols all their addresses fit.</summary>
    public async Task<DeviceTemplateDto> TemplateAsync(long itemId, CancellationToken ct)
    {
        var modelId = await db.Items.Where(i => i.Id == itemId).Select(i => i.ModelId).FirstOrDefaultAsync(ct);
        var templates = modelId is null ? [] : await db.ModelPointTemplates.AsNoTracking().Where(t => t.ModelId == modelId).OrderBy(t => t.Id).ToListAsync(ct);
        string[] protocols = templates.Count == 0 ? []
            : [.. Protocols.All.Where(p => templates.All(t => reader.Driver(p).ValidateAddress(t.Address.Replace("{n}", "1"), t.DataType) is null))];
        return new DeviceTemplateDto(protocols, templates.Any(t => t.Address.Contains("{n}")), [.. templates.Select(t => t.Name)]);
    }

    public async Task<DeviceDto> UpdateAsync(long id, DeviceWriteDto dto, CancellationToken ct)
    {
        var device = await db.DeviceConnections.FirstOrDefaultAsync(d => d.Id == id, ct) ?? throw ApiException.NotFound("Device", id);
        await ValidateDeviceAsync(dto, ct);
        if (device.Protocol != dto.Protocol && await db.Points.AnyAsync(p => p.DeviceConnectionId == id, ct))
            throw ApiException.Conflict("The protocol cannot change while the device has points. Delete its points first.");
        var moved = device.ItemId != dto.ItemId;
        Apply(device, dto);
        if (!dto.Enabled) device.CommStatus = "unknown";
        await db.SaveChangesAsync(ct);
        if (moved)
            await db.Points.Where(p => p.DeviceConnectionId == id && p.ItemId != dto.ItemId)
                .ExecuteUpdateAsync(s => s.SetProperty(p => p.ItemId, dto.ItemId), ct);
        return await GetAsync(id, ct);
    }

    public async Task DeleteAsync(long id, CancellationToken ct)
    {
        var device = await db.DeviceConnections.FirstOrDefaultAsync(d => d.Id == id, ct) ?? throw ApiException.NotFound("Device", id);
        var pointIds = await db.Points.Where(p => p.DeviceConnectionId == id).Select(p => p.Id).ToListAsync(ct);
        db.DeviceConnections.Remove(device);
        await db.SaveChangesAsync(ct);
        foreach (var p in pointIds) cache.Remove(p);
    }

    private async Task ValidateDeviceAsync(DeviceWriteDto dto, CancellationToken ct)
    {
        await deviceValidator.EnsureValidAsync(dto, ct);
        if (!await db.Items.AnyAsync(i => i.Id == dto.ItemId, ct)) throw ApiException.Invalid("itemId", $"Item {dto.ItemId} does not exist.");
    }

    private void Apply(DeviceConnection d, DeviceWriteDto dto)
    {
        d.ItemId = dto.ItemId;
        d.Protocol = dto.Protocol;
        d.Host = dto.Host.Trim();
        d.Port = dto.Port;
        d.SnmpVersion = dto.Protocol == "snmp" ? dto.SnmpVersion : null;
        d.V3User = dto.Protocol == "snmp" && dto.SnmpVersion == "v3" ? dto.V3User : null;
        d.V3AuthProto = d.V3User is null ? null : dto.V3AuthProto?.ToUpperInvariant();
        d.V3PrivProto = d.V3User is null ? null : dto.V3PrivProto?.ToUpperInvariant();
        d.Community = dto.Protocol != "snmp" ? null : Secret(d.Community, dto.Community);
        d.V3AuthSecret = d.V3User is null ? null : Secret(d.V3AuthSecret, dto.V3AuthSecret);
        d.V3PrivSecret = d.V3User is null ? null : Secret(d.V3PrivSecret, dto.V3PrivSecret);
        d.ModbusUnitId = dto.Protocol == "modbus" ? dto.ModbusUnitId : null;
        d.BacnetDeviceInstance = dto.Protocol == "bacnet" ? dto.BacnetDeviceInstance : null;
        d.PollIntervalS = dto.PollIntervalS;
        d.TimeoutMs = dto.TimeoutMs;
        d.Retries = dto.Retries;
        d.Enabled = dto.Enabled;
    }

    /// <summary>null keeps the stored secret, "" clears it, anything else is encrypted and stored.</summary>
    private string? Secret(string? stored, string? incoming) => incoming switch
    {
        null => stored,
        "" => null,
        _ => secrets.Protect(incoming),
    };

    // ---- test + template ----
    public async Task<DeviceTestDto> TestAsync(long id, CancellationToken ct)
    {
        var device = await db.DeviceConnections.AsNoTracking().FirstOrDefaultAsync(d => d.Id == id, ct) ?? throw ApiException.NotFound("Device", id);
        var points = await db.Points.AsNoTracking().Where(p => p.DeviceConnectionId == id && p.Enabled).OrderBy(p => p.Id).ToListAsync(ct);
        var read = await reader.ReadAsync(device, points, ct);
        var byId = read.Points.ToDictionary(r => r.PointId);
        return new DeviceTestDto(read.Reached, read.Error, read.DurationMs, [.. points.Select(p =>
        {
            var r = byId.GetValueOrDefault(p.Id);
            return new DeviceTestPointDto(p.Id, p.Name, p.Address, r?.Value, r?.Text, p.Unit, r?.Error ?? (r is null ? "Not read." : null));
        })]);
    }

    /// <summary>
    /// Creates the item's model point templates as points of this device, with their default alarm rules.
    /// An address that already exists on the device is skipped.
    /// <paramref name="index"/> replaces {n} in template addresses (e.g. the PDU number in an OID).
    /// </summary>
    public async Task<ApplyTemplateResultDto> ApplyTemplateAsync(long id, int? index, CancellationToken ct)
    {
        var device = await db.DeviceConnections.AsNoTracking().FirstOrDefaultAsync(d => d.Id == id, ct) ?? throw ApiException.NotFound("Device", id);
        var modelId = await db.Items.Where(i => i.Id == device.ItemId).Select(i => i.ModelId).FirstOrDefaultAsync(ct);
        if (modelId is null) throw ApiException.Conflict("The device's item has no model, so there is no template to apply.");
        var templates = await db.ModelPointTemplates.AsNoTracking().Where(t => t.ModelId == modelId).OrderBy(t => t.Id).ToListAsync(ct);
        if (templates.Count == 0) throw ApiException.Conflict("The model has no point templates.");
        if (index is null && templates.Any(t => t.Address.Contains("{n}")))
            throw ApiException.Invalid("index", "The template addresses contain {n}; give the device index (?index=n).");

        var existing = (await db.Points.Where(p => p.DeviceConnectionId == id).Select(p => p.Address).ToListAsync(ct))
            .ToHashSet(StringComparer.OrdinalIgnoreCase);
        var driver = reader.Driver(device.Protocol);
        var created = new List<Point>();
        var skipped = 0;
        foreach (var t in templates)
        {
            var address = t.Address.Replace("{n}", index?.ToString() ?? "");
            if (!existing.Add(address)) { skipped++; continue; }
            if (driver.ValidateAddress(address, t.DataType) is { } error) throw ApiException.Invalid("templates", $"{t.Name}: {error}");
            created.Add(new Point
            {
                DeviceConnectionId = id, ItemId = device.ItemId, Name = t.Name, Role = t.Role, Address = address,
                DataType = t.DataType, Scale = t.Scale, Offset = t.Offset, Unit = t.Unit,
            });
        }
        db.Points.AddRange(created);
        await db.SaveChangesAsync(ct);
        // Default alarm rules from the template limits (plan 14.1).
        await alarmRules.AddDefaultRulesAsync(created, ct);
        await db.SaveChangesAsync(ct);
        var ids = created.Select(p => p.Id).ToHashSet();
        var dtos = await ProjectPoints(db.Points.AsNoTracking().Where(p => ids.Contains(p.Id))).ToListAsync(ct);
        return new ApplyTemplateResultDto(created.Count, skipped, [.. dtos.OrderBy(p => p.Id)]);
    }

    // ---- points ----
    public async Task<List<PointDto>> PointsAsync(long? deviceId, long? itemId, long? cabinetId, string? role, CancellationToken ct)
    {
        var q = db.Points.AsNoTracking();
        if (deviceId is not null) q = q.Where(p => p.DeviceConnectionId == deviceId);
        if (itemId is not null) q = q.Where(p => p.ItemId == itemId);
        if (cabinetId is not null) q = q.Where(p => db.Items.Any(i => i.Id == p.ItemId && i.CabinetId == cabinetId));
        if (!string.IsNullOrEmpty(role)) q = q.Where(p => p.Role == role);
        var list = await ProjectPoints(q).ToListAsync(ct);
        return [.. list.OrderBy(p => p.ItemName, StringComparer.OrdinalIgnoreCase).ThenBy(p => p.Id).Select(Fresh)];
    }

    public async Task<PointDto> GetPointAsync(long id, CancellationToken ct) =>
        Fresh(await ProjectPoints(db.Points.AsNoTracking().Where(p => p.Id == id)).FirstOrDefaultAsync(ct) ?? throw ApiException.NotFound("Point", id));

    /// <summary>Overlays the poller's in-memory value, which can be newer than the row.</summary>
    private PointDto Fresh(PointDto p) =>
        cache.TryGet(p.Id, out var v) && v.Ts >= (p.LastTs ?? DateTime.MinValue)
            ? p with { LastValue = v.Value, LastText = v.Text, LastTs = v.Ts, Quality = v.Quality }
            : p;

    private IQueryable<PointDto> ProjectPoints(IQueryable<Point> q) =>
        from p in q
        join i in db.Items on p.ItemId equals i.Id
        select new PointDto(p.Id, p.DeviceConnectionId, p.ItemId, i.Name, p.Name, p.Role, p.Address, p.DataType, p.Scale, p.Offset,
            p.Unit, p.LogIntervalS, p.Enabled, p.LastValue, p.LastText, p.LastTs, p.Quality);

    public async Task<PointDto> CreatePointAsync(PointWriteDto dto, CancellationToken ct)
    {
        var device = await ValidatePointAsync(dto, null, ct);
        var point = new Point { DeviceConnectionId = device.Id, ItemId = dto.ItemId ?? device.ItemId };
        ApplyPoint(point, dto);
        db.Points.Add(point);
        await db.SaveChangesAsync(ct);
        return await GetPointAsync(point.Id, ct);
    }

    public async Task<PointDto> UpdatePointAsync(long id, PointWriteDto dto, CancellationToken ct)
    {
        var point = await db.Points.FirstOrDefaultAsync(p => p.Id == id, ct) ?? throw ApiException.NotFound("Point", id);
        var device = await ValidatePointAsync(dto, id, ct);
        var addressChanged = !string.Equals(point.Address, dto.Address.Trim(), StringComparison.Ordinal) || point.DataType != dto.DataType;
        point.DeviceConnectionId = device.Id;
        point.ItemId = dto.ItemId ?? device.ItemId;
        ApplyPoint(point, dto);
        if (addressChanged) point.Quality = "stale";
        await db.SaveChangesAsync(ct);
        if (addressChanged) cache.Remove(id);
        return await GetPointAsync(id, ct);
    }

    public async Task DeletePointAsync(long id, CancellationToken ct)
    {
        var point = await db.Points.FirstOrDefaultAsync(p => p.Id == id, ct) ?? throw ApiException.NotFound("Point", id);
        db.Points.Remove(point);
        await db.SaveChangesAsync(ct);
        cache.Remove(id);
    }

    private async Task<DeviceConnection> ValidatePointAsync(PointWriteDto dto, long? pointId, CancellationToken ct)
    {
        await pointValidator.EnsureValidAsync(dto, ct);
        var device = await db.DeviceConnections.AsNoTracking().FirstOrDefaultAsync(d => d.Id == dto.DeviceConnectionId, ct)
            ?? throw ApiException.Invalid("deviceConnectionId", $"Device {dto.DeviceConnectionId} does not exist.");
        if (reader.Driver(device.Protocol).ValidateAddress(dto.Address.Trim(), dto.DataType) is { } error)
            throw ApiException.Invalid("address", error);
        if (dto.ItemId is { } itemId && !await db.Items.AnyAsync(i => i.Id == itemId, ct))
            throw ApiException.Invalid("itemId", $"Item {itemId} does not exist.");
        var address = dto.Address.Trim();
        if (await db.Points.AnyAsync(p => p.DeviceConnectionId == device.Id && p.Address == address && p.Id != pointId, ct))
            throw ApiException.Conflict($"The device already has a point at {address}.");
        return device;
    }

    private static void ApplyPoint(Point p, PointWriteDto dto)
    {
        p.Name = dto.Name.Trim();
        p.Role = dto.Role.Trim();
        p.Address = dto.Address.Trim();
        p.DataType = dto.DataType;
        p.Scale = dto.Scale;
        p.Offset = dto.Offset;
        p.Unit = string.IsNullOrWhiteSpace(dto.Unit) ? null : dto.Unit.Trim();
        p.LogIntervalS = dto.LogIntervalS;
        p.Enabled = dto.Enabled;
    }
}
