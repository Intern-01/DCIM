using Dcim.Api.Common.Security;
using Dcim.Api.Database;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Dcim.Api.Modules.System;

public record SystemInfoDto(string Name, string Version, string Environment, DateTime ServerTimeUtc, int SettingsCount, string CurrentUser);

[ApiController]
[Route("api/system")]
[Authorize(Policy = Policies.Viewer)]
[Tags("System")]
public class SystemController(DcimDbContext db, IWebHostEnvironment env, ICurrentUser user, TimeProvider clock) : ControllerBase
{
    /// <summary>Basic facts about this DCIM server.</summary>
    [HttpGet("info")]
    public async Task<SystemInfoDto> Info(CancellationToken ct) => new(
        "DCIM",
        typeof(SystemController).Assembly.GetName().Version?.ToString(3) ?? "0.1.0",
        env.EnvironmentName,
        clock.GetUtcNow().UtcDateTime,
        await db.Settings.CountAsync(ct),
        user.Username);
}
