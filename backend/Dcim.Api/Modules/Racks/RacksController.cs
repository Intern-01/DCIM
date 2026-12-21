using Dcim.Api.Common.Security;
using FluentValidation;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Dcim.Api.Modules.Racks;

[ApiController]
[Route("api")]
[Tags("Racks")]
[Authorize(Policy = Policies.Viewer)]
public class RacksController(RackService service) : ControllerBase
{
    /// <summary>Items by U and face, zero-U items, reservations and the rack summary.</summary>
    [HttpGet("racks/{id:long}/elevation")]
    public Task<ElevationDto> Elevation(long id, CancellationToken ct) => service.ElevationAsync(id, ct);

    /// <summary>U, power, weight, amps and BTU/h: capacity vs budgeted (measured values from phase 5).</summary>
    [HttpGet("racks/{id:long}/summary")]
    public Task<RackSummaryDto> Summary(long id, CancellationToken ct) => service.SummaryAsync(id, ct);

    [HttpGet("racks/{id:long}/reservations")]
    public Task<List<ReservationDto>> Reservations(long id, CancellationToken ct) => service.ReservationsAsync(id, ct);

    [HttpPost("racks/{id:long}/reservations")]
    [Authorize(Policy = Policies.Editor)]
    public Task<ReservationDto> Reserve(long id, ReservationWriteDto dto, [FromServices] IValidator<ReservationWriteDto> validator, CancellationToken ct) =>
        service.ReserveAsync(id, dto, validator, ct);

    [HttpDelete("reservations/{id:long}")]
    [Authorize(Policy = Policies.Editor)]
    public async Task<IActionResult> DeleteReservation(long id, CancellationToken ct)
    {
        await service.DeleteReservationAsync(id, ct);
        return NoContent();
    }
}
