using Dcim.Api.Common.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Dcim.Api.Modules.Dashboard;

/// <summary>Dashboard pages (plan §4, M15). Each takes <c>locationId</c>: that location and everything below it; none = all.</summary>
[ApiController]
[Route("api/dashboard")]
[Tags("Dashboard")]
[Authorize(Policy = Policies.Viewer)]
public class DashboardController(DashboardService service) : ControllerBase
{
    /// <summary>UPS, generator and cooling tiles first (grey space), then space, power, devices, alarms, rooms and the hottest racks.</summary>
    [HttpGet("overview")]
    public Task<OverviewDto> Overview([FromQuery] long? locationId, CancellationToken ct) => service.OverviewAsync(locationId, ct);

    /// <summary>Item counts by class, status, room, make, model; class × status; devices by protocol and status.</summary>
    [HttpGet("inventory")]
    public Task<InventoryDto> Inventory([FromQuery] long? locationId, CancellationToken ct) => service.InventoryAsync(locationId, ct);

    /// <summary>U used / reserved / free per room and per rack.</summary>
    [HttpGet("space")]
    public Task<SpaceDto> Space([FromQuery] long? locationId, CancellationToken ct) => service.SpaceAsync(locationId, ct);

    /// <summary>UPS, generator and floor PDU readings; rack budget vs measured kW; power chain warning count.</summary>
    [HttpGet("power")]
    public Task<PowerDashDto> Power([FromQuery] long? locationId, CancellationToken ct) => service.PowerAsync(locationId, ct);

    /// <summary>Measured load of the racks over the last <c>hours</c> (default 24): the sum of their rack PDUs.</summary>
    [HttpGet("power-trend")]
    public Task<PowerTrendDto> PowerTrend([FromQuery] long? locationId, [FromQuery] int hours = 24, CancellationToken ct = default) =>
        service.PowerTrendAsync(locationId, hours, ct);

    /// <summary>Room temperature and humidity now and over the last <c>hours</c> (default 24), rack inlets, cooling units.</summary>
    [HttpGet("environment")]
    public Task<EnvironmentDto> Environment([FromQuery] long? locationId, [FromQuery] int hours = 24, CancellationToken ct = default) =>
        service.EnvironmentAsync(locationId, hours, ct);

    /// <summary>Active alarm counts, by room, newest 50 (alarms are raised from phase 14 on).</summary>
    [HttpGet("alarms")]
    public Task<AlarmsDashDto> Alarms([FromQuery] long? locationId, CancellationToken ct) => service.AlarmsAsync(locationId, ct);
}
