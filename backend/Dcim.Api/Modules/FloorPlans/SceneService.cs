using Dcim.Api.Database;
using Dcim.Api.Database.Entities;
using Dcim.Api.Modules.Racks;
using Microsoft.EntityFrameworkCore;

namespace Dcim.Api.Modules.FloorPlans;

/// <summary>
/// Everything the 2D/3D floor views draw for one room (plan step 3.4): the grid, the background, every placed object with
/// footprint, height, status, alarm and device state; rack capacity and power; sensors with their latest values;
/// key live values of UPS, generators, CRACs and floor PDUs.
/// </summary>
public sealed class SceneService(DcimDbContext db, FloorPlanRules rules, RackService racks, Dcim.Api.Modules.Telemetry.DerivedValues derived,
    Dcim.Api.Common.Security.LocationScope scope)
{
    private static readonly Dictionary<string, string[]> KeyRoles = new()
    {
        [ItemClasses.Ups] = ["ups_mode", "ups_alarm", "ups_input_v", "ups_output_v", "ups_battery_pct", "ups_battery_temp", "ups_load_pct", "ups_output_kw", "ups_runtime_min"],
        [ItemClasses.Generator] = ["gen_status", "gen_mode", "gen_ats_position", "gen_alarm", "gen_fuel_pct", "gen_battery_v", "gen_engine_temp", "gen_run_hours", "gen_output_kw"],
        [ItemClasses.Crac] = ["crac_status", "crac_alarm", "crac_supply_temp", "crac_return_temp", "crac_fan_pct", "humidity", "crac_cooling_pct"],
        [ItemClasses.FloorPdu] = ["pdu_kw", "pdu_inlet_a", "pdu_voltage", "pdu_kwh"],
    };

    /// <summary>Height of a rack sensor above the floor, as a share of the rack height.</summary>
    private static double SensorHeightShare(string? position) => position switch
    {
        "front_top" or "rear_top" => 0.85,
        "front_bottom" or "rear_bottom" => 0.15,
        _ => 0.5,
    };

    public async Task<SceneDto> GetAsync(long roomId, CancellationToken ct)
    {
        await scope.EnsureVisibleAsync(roomId, "Location", roomId, ct);
        var plan = await rules.PlanAsync(roomId, ct);
        var room = await db.Locations.AsNoTracking().FirstAsync(l => l.Id == roomId, ct);
        var cols = FloorPlanGeometry.GridCount(plan.LengthM, plan.TileSizeM);
        var rows = FloorPlanGeometry.GridCount(plan.WidthM, plan.TileSizeM);
        var (cl, rl) = FloorPlanGeometry.Labels(cols, rows, plan.OriginCorner);

        // placed objects, plus everything inside placed racks (for sensors, PDUs, alarms)
        var placed = await db.Items.AsNoTracking()
            .Where(i => i.LocationId == roomId && i.CabinetId == null && i.GridCol != null && i.GridRow != null).ToListAsync(ct);
        var rackIds = placed.Where(i => i.ItemClass == ItemClasses.Cabinet).Select(i => i.Id).ToList();
        var contents = await db.Items.AsNoTracking().Where(i => i.CabinetId != null && rackIds.Contains(i.CabinetId.Value)).ToListAsync(ct);
        var allIds = placed.Select(i => i.Id).Concat(contents.Select(i => i.Id)).ToList();

        var modelIds = placed.Concat(contents).Where(i => i.ModelId != null).Select(i => i.ModelId!.Value).Distinct().ToList();
        var models = await db.Models.AsNoTracking().Where(m => modelIds.Contains(m.Id)).ToDictionaryAsync(m => m.Id, ct);
        var makeIds = models.Values.Select(m => m.MakeId).Distinct().ToList();
        var makes = await db.Makes.AsNoTracking().Where(k => makeIds.Contains(k.Id)).ToDictionaryAsync(k => k.Id, k => k.Name, ct);
        var cabinets = await (from c in db.CabinetDetails.AsNoTracking()
                              join r0 in db.Rows on c.RowId equals r0.Id into rj
                              from r in rj.DefaultIfEmpty()
                              where rackIds.Contains(c.ItemId)
                              select new { c.ItemId, c.TotalU, RowName = r.Name }).ToDictionaryAsync(c => c.ItemId, ct);

        var unitIds = placed.Where(i => KeyRoles.ContainsKey(i.ItemClass)).Select(i => i.Id).ToList();
        var ratings = await db.PowerEquipmentDetails.AsNoTracking().Where(p => unitIds.Contains(p.ItemId))
            .ToDictionaryAsync(p => p.ItemId, p => new SceneRatingDto(p.RatingKva, p.RatingKw, p.RedundancyGroup, p.FuelTankL, p.FuelUseLPerKwh), ct);

        var points = await db.Points.AsNoTracking().Where(p => allIds.Contains(p.ItemId) && p.Enabled).ToListAsync(ct);
        var pointsByItem = points.ToLookup(p => p.ItemId);
        var comm = (await db.DeviceConnections.AsNoTracking().Where(d => allIds.Contains(d.ItemId) && d.Enabled)
                .Select(d => new { d.ItemId, d.CommStatus }).ToListAsync(ct))
            .GroupBy(d => d.ItemId)
            .ToDictionary(g => g.Key, g => g.Any(d => d.CommStatus == "offline") ? "offline" : g.Any(d => d.CommStatus == "unknown") ? "unknown" : "online");
        var alarms = await ActiveAlarmsAsync(allIds, ct);
        var live = await derived.RacksAsync(rackIds, ct);
        var summaries = await racks.SummariesAsync(rackIds, live, ct);
        var insideRack = contents.ToLookup(c => c.CabinetId!.Value);
        var areas = (await db.FloorAreas.AsNoTracking().Where(a => a.FloorPlanId == plan.Id).OrderBy(a => a.Id).ToListAsync(ct)).ConvertAll(FloorAreaService.ToDto);
        var environment = (await derived.RoomsAsync([roomId], ct)).GetValueOrDefault(roomId);

        var objects = new List<SceneObjectDto>();
        foreach (var i in placed.OrderBy(i => i.ItemClass).ThenBy(i => i.Name))
        {
            var model = i.ModelId is { } mid ? models.GetValueOrDefault(mid) : null;
            var own = SizeDto.Of(i);
            var (fc, fr) = FloorPlanGeometry.Footprint(i.ItemClass, model, plan.TileSizeM, i.RotationDeg, own);
            var (w, d) = FloorPlanGeometry.SizeMm(i.ItemClass, model, own);
            var (modelW, modelD) = FloorPlanGeometry.SizeMm(i.ItemClass, model);
            cabinets.TryGetValue(i.Id, out var cab);
            var height = FloorPlanGeometry.HeightMm(i.ItemClass, model, cab?.TotalU, own);
            var rect = new TileRect(i.GridCol!.Value, i.GridRow!.Value, fc, fr);
            var inside = insideRack[i.Id].ToList();
            var family = inside.Select(c => c.Id).Append(i.Id).ToList();

            var obj = new SceneObjectDto
            {
                Id = i.Id, Name = i.Name, ItemClass = i.ItemClass, Status = i.Status, ModelName = model?.Name,
                MakeName = model is null ? null : makes.GetValueOrDefault(model.MakeId), Customer = i.Customer,
                GridCol = rect.Col, GridRow = rect.Row, RotationDeg = i.RotationDeg, FootprintCols = fc, FootprintRows = fr,
                WidthMm = w, DepthMm = d, HeightMm = height,
                Size = own, ModelSize = new SizeDto(modelW, modelD, FloorPlanGeometry.HeightMm(i.ItemClass, model, cab?.TotalU)), Tiles = FloorPlanGeometry.RangeLabel(rect, cols, rows, plan.OriginCorner),
                CommStatus = Worst(family.Select(id => comm.GetValueOrDefault(id))),
                Alarm = Combine(family.Select(id => alarms.GetValueOrDefault(id))),
            };

            if (i.ItemClass == ItemClasses.Cabinet)
            {
                var s = summaries[i.Id];
                obj = obj with
                {
                    Rack = new SceneRackDto(s.TotalU, s.UsedU, s.UsedPct, Math.Round(s.BudgetedW / 1000, 2),
                        s.MeasuredKw, s.PowerLimitKw, s.BudgetPct, s.MaxInletC, cab?.RowName, s.ItemCount,
                        inside.Count(c => c.ItemClass == ItemClasses.Sensor))
                    {
                        MeasuredPct = s.MeasuredKw is { } kw && s.PowerLimitKw is > 0 ? Math.Round(kw / s.PowerLimitKw.Value * 100, 1) : null,
                        WeightKg = Math.Round(s.WeightKg, 1),
                        MaxWeightKg = s.MaxWeightKg,
                        WeightPct = s.MaxWeightKg is > 0 ? Math.Round(s.WeightKg / s.MaxWeightKg.Value * 100, 1) : null,
                    },
                };
                // sensors in the rack become their own scene objects, positioned on the rack's front or rear face
                foreach (var sensor in inside.Where(c => c.ItemClass == ItemClasses.Sensor))
                {
                    var (x, y) = FaceCentre(rect, i.RotationDeg, (sensor.SensorPosition ?? "front_mid").StartsWith("rear"));
                    objects.Add(SensorObject(sensor, models, makes, pointsByItem, comm, alarms, i.Id, i.Name,
                        x, y, Math.Round(height / 1000 * SensorHeightShare(sensor.SensorPosition), 2), null));
                }
            }
            else if (i.ItemClass == ItemClasses.Sensor)
            {
                objects.Add(SensorObject(i, models, makes, pointsByItem, comm, alarms, null, null, rect.Col + 0.5, rect.Row + 0.5, 1.5, rect)
                    with { Tiles = obj.Tiles });
                continue;
            }
            else if (KeyRoles.TryGetValue(i.ItemClass, out var roles))
            {
                obj = obj with
                {
                    Values = pointsByItem[i.Id].Where(p => roles.Contains(p.Role)).OrderBy(p => Array.IndexOf(roles, p.Role))
                        .Select(Live).ToList(),
                    Rating = ratings.GetValueOrDefault(i.Id),
                };
            }
            objects.Add(obj);
        }

        var unplaced = await db.Items.CountAsync(i => i.LocationId == roomId && i.CabinetId == null && i.GridCol == null
            && FloorPlanGeometry.PlaceableClasses.Contains(i.ItemClass) && i.Status != ItemStatuses.Storage && i.Status != ItemStatuses.Archived, ct);

        return new SceneDto(roomId, room.Name, room.SpaceType,
            new SceneGridDto(cols, rows, plan.TileSizeM, plan.LengthM, plan.WidthM, plan.OriginCorner, cl, rl),
            FloorPlanService.Background(plan), objects, unplaced, DateTime.UtcNow)
        {
            Environment = environment is null ? null : new SceneEnvironmentDto(environment.AvgTempC, environment.MaxTempC,
                environment.AvgHumidityPct, environment.MaxHumidityPct, environment.SensorCount),
            Areas = areas,
            Vents = FloorPlanGeometry.Tiles(plan.VentTiles),
        };
    }

    public async Task<List<RackFrontDto>> RackFrontsAsync(long roomId, CancellationToken ct)
    {
        await scope.EnsureVisibleAsync(roomId, "Location", roomId, ct);
        var rows = await (from i in db.Items.AsNoTracking()
                          join c in db.Items on i.CabinetId equals c.Id
                          join m0 in db.Models on i.ModelId equals m0.Id into mj
                          from m in mj.DefaultIfEmpty()
                          where c.LocationId == roomId && c.GridCol != null && i.UPosition != null && (m == null || m.Mounting != "zero_u")
                          orderby i.CabinetId, i.UPosition descending
                          select new { CabinetId = c.Id, i.Id, i.Name, i.ItemClass, m.RuHeight, i.UPosition, i.Face, i.Status }).ToListAsync(ct);
        return rows.GroupBy(r => r.CabinetId).Select(g => new RackFrontDto(g.Key,
            g.Select(r => new RackFrontItemDto(r.Id, r.Name, r.ItemClass, Math.Max(1, r.RuHeight ?? 1), r.UPosition!.Value, r.Face, r.Status)).ToList())).ToList();
    }

    /// <summary>
    /// The racks on the plan that hold an item whose make or model has the text in it, with the count of each make and model.
    /// Everything in a rack counts, also what takes no U. Searched: asset name, make and model, serial number, asset tag,
    /// management IP, host name, the address a device is read at, and customer. Fewer than two characters find nothing.
    /// </summary>
    public async Task<List<RackFoundDto>> FindAsync(long roomId, string? search, CancellationToken ct)
    {
        await scope.EnsureVisibleAsync(roomId, "Location", roomId, ct);
        var text = search?.Trim() ?? "";
        if (text.Length < 2) return [];
        var like = $"%{text.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_")}%";
        // the rack itself is searched like what stands in it, but for its name and model: the list beside the map finds racks by name
        var rows = await (from i in db.Items.AsNoTracking()
                          join c in db.Items on i.CabinetId ?? i.Id equals c.Id
                          join m0 in db.Models on i.ModelId equals m0.Id into mj
                          from m in mj.DefaultIfEmpty()
                          join k0 in db.Makes on m.MakeId equals k0.Id into kj
                          from k in kj.DefaultIfEmpty()
                          where c.LocationId == roomId && c.GridCol != null && c.ItemClass == ItemClasses.Cabinet && i.Status != ItemStatuses.Archived
                          let byModel = i.Id != c.Id && EF.Functions.ILike(k.Name + " " + m.Name, like)
                          let byOwn = (i.Id != c.Id && EF.Functions.ILike(i.Name, like))
                                      || EF.Functions.ILike(i.SerialNo!, like) || EF.Functions.ILike(i.AssetTag!, like)
                                      || EF.Functions.ILike(i.MgmtIp!, like) || EF.Functions.ILike(i.Hostname!, like)
                                      || db.DeviceConnections.Any(d => d.ItemId == i.Id && EF.Functions.ILike(d.Host, like))
                          let byCustomer = EF.Functions.ILike(i.Customer!, like)
                          where byModel || byOwn || byCustomer
                          select new { CabinetId = c.Id, i.Name, Make = k.Name, Model = m.Name, i.Customer, ByModel = byModel, ByOwn = byOwn }).ToListAsync(ct);
        // counted per model when the make or model matched, listed by its own name when something of its own did (name, serial number,
        // asset tag, IP address, host name), and counted per customer when only the customer did
        return rows.GroupBy(r => r.CabinetId)
            .Select(g => new RackFoundDto(g.Key, g.Count(),
                g.Where(r => r.ByModel).GroupBy(r => $"{r.Make} {r.Model}").Select(m => new FoundModelDto(m.Key, m.Count()))
                    .Concat(g.Where(r => !r.ByModel && !r.ByOwn).GroupBy(r => r.Customer ?? "").Select(c => new FoundModelDto(c.Key, c.Count())))
                    .Concat(g.Where(r => !r.ByModel && r.ByOwn).Select(r => new FoundModelDto(r.Name, 1)))
                    .OrderByDescending(f => f.Count).ThenBy(f => f.Name.Length).ThenBy(f => f.Name, StringComparer.OrdinalIgnoreCase).ToList()))
            .ToList();
    }

    private static SceneObjectDto SensorObject(Item s, Dictionary<long, ItemModel> models, Dictionary<long, string> makes, ILookup<long, Point> points,
        Dictionary<long, string> comm, Dictionary<long, AlarmStateDto> alarms, long? cabinetId, string? cabinetName, double x, double y, double heightM, TileRect? rect)
    {
        var model = s.ModelId is { } mid ? models.GetValueOrDefault(mid) : null;
        var temp = points[s.Id].FirstOrDefault(p => p.Role == "temperature");
        var hum = points[s.Id].FirstOrDefault(p => p.Role == "humidity");
        return new SceneObjectDto
        {
            Id = s.Id, Name = s.Name, ItemClass = s.ItemClass, Status = s.Status, ModelName = model?.Name,
            MakeName = model is null ? null : makes.GetValueOrDefault(model.MakeId),
            GridCol = rect?.Col, GridRow = rect?.Row, RotationDeg = s.RotationDeg, FootprintCols = 0, FootprintRows = 0,
            CommStatus = comm.GetValueOrDefault(s.Id) ?? "none", Alarm = alarms.GetValueOrDefault(s.Id) ?? new AlarmStateDto("none", 0),
            Sensor = new SceneSensorDto(cabinetId, cabinetName, s.SensorPosition ?? (cabinetId is null ? "room" : "front_mid"),
                Math.Round(x, 3), Math.Round(y, 3), heightM, temp?.LastValue, hum?.LastValue, temp?.LastTs ?? hum?.LastTs),
            Values = points[s.Id].Select(Live).ToList(),
        };
    }

    /// <summary>Centre of the rack's front (or rear) edge in tile coordinates. Rotation 0 = front faces higher rows.</summary>
    private static (double X, double Y) FaceCentre(TileRect r, int rotation, bool rear)
    {
        var facing = (rotation + (rear ? 180 : 0)) % 360;
        double cx = r.Col + r.Cols / 2.0, cy = r.Row + r.Rows / 2.0;
        return facing switch
        {
            0 => (cx, r.Bottom),
            90 => (r.Col, cy),
            180 => (cx, r.Row),
            _ => (r.Right, cy),
        };
    }

    private async Task<Dictionary<long, AlarmStateDto>> ActiveAlarmsAsync(List<long> itemIds, CancellationToken ct)
    {
        var byPoint = from a in db.Alarms.AsNoTracking()
                      join p in db.Points on a.PointId equals p.Id
                      where a.State == "active" && itemIds.Contains(p.ItemId)
                      select new { p.ItemId, a.Severity };
        var byDevice = from a in db.Alarms.AsNoTracking()
                       join d in db.DeviceConnections on a.DeviceConnectionId equals d.Id
                       where a.State == "active" && a.PointId == null && itemIds.Contains(d.ItemId)
                       select new { d.ItemId, a.Severity };
        var list = (await byPoint.ToListAsync(ct)).Concat(await byDevice.ToListAsync(ct));
        return list.GroupBy(a => a.ItemId).ToDictionary(g => g.Key,
            g => new AlarmStateDto(g.Any(a => a.Severity == "critical") ? "critical" : "warning", g.Count()));
    }

    private static AlarmStateDto Combine(IEnumerable<AlarmStateDto?> states)
    {
        var list = states.Where(s => s is not null && s.Count > 0).ToList();
        if (list.Count == 0) return new AlarmStateDto("none", 0);
        return new AlarmStateDto(list.Any(s => s!.State == "critical") ? "critical" : "warning", list.Sum(s => s!.Count));
    }

    private static string Worst(IEnumerable<string?> states)
    {
        var s = states.Where(x => x is not null).ToList();
        return s.Count == 0 ? "none" : s.Contains("offline") ? "offline" : s.Contains("unknown") ? "unknown" : "online";
    }

    private static LiveValueDto Live(Point p) => new(p.Id, p.Role, p.Name, p.LastValue, p.LastText, p.Unit, p.LastTs, p.Quality);
}
