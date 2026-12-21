using Dcim.Api.Common.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Dcim.Api.Modules.Auth;

/// <summary>Sign-in and the signed-in user (plan §4, M24).</summary>
[ApiController]
[Route("api/auth")]
[Tags("Auth")]
public class AuthController(AuthService service) : ControllerBase
{
    /// <summary>Login banner and password rule for the sign-in page.</summary>
    [HttpGet("login-page")]
    [AllowAnonymous]
    public Task<LoginPageDto> LoginPage(CancellationToken ct) => service.LoginPageAsync(ct);

    /// <summary>Sign in: a token valid for the session timeout, and the user. 401 wrong name or password, 423 locked.</summary>
    [HttpPost("login")]
    [AllowAnonymous]
    public Task<LoginResultDto> Login(LoginDto dto, CancellationToken ct) => service.LoginAsync(dto, ct);

    /// <summary>The signed-in user.</summary>
    [HttpGet("me")]
    [Authorize]
    public Task<UserDto> Me(CancellationToken ct) => service.MeAsync(ct);

    /// <summary>A new token for an active session (role and status are read again).</summary>
    [HttpPost("refresh")]
    [Authorize]
    public Task<LoginResultDto> Refresh(CancellationToken ct) => service.RefreshAsync(ct);

    /// <summary>Change the own password; returns a new token.</summary>
    [HttpPost("change-password")]
    [Authorize]
    public Task<LoginResultDto> ChangePassword(ChangePasswordDto dto, CancellationToken ct) => service.ChangePasswordAsync(dto, ct);
}

/// <summary>Users, roles and location scope (plan §4, M24). Admin only.</summary>
[ApiController]
[Route("api/users")]
[Tags("Users")]
[Authorize(Policy = Policies.Admin)]
public class UsersController(AuthService service) : ControllerBase
{
    [HttpGet]
    public Task<List<UserDto>> List(CancellationToken ct) => service.UsersAsync(ct);

    [HttpGet("{id:long}")]
    public Task<UserDto> Get(long id, CancellationToken ct) => service.GetUserAsync(id, ct);

    [HttpPost]
    public async Task<ActionResult<UserDto>> Create(UserWriteDto dto, CancellationToken ct)
    {
        var user = await service.CreateUserAsync(dto, ct);
        return CreatedAtAction(nameof(Get), new { id = user.Id }, user);
    }

    /// <summary>Edit a user; a password given here is a reset (with "must change" as sent) and unlocks the account.</summary>
    [HttpPut("{id:long}")]
    public Task<UserDto> Update(long id, UserWriteDto dto, CancellationToken ct) => service.UpdateUserAsync(id, dto, ct);

    [HttpDelete("{id:long}")]
    public async Task<IActionResult> Delete(long id, CancellationToken ct)
    {
        await service.DeleteUserAsync(id, ct);
        return NoContent();
    }

    /// <summary>Locations the user may see (none = all).</summary>
    [HttpPut("{id:long}/scopes")]
    public Task<UserDto> Scopes(long id, ScopesDto dto, CancellationToken ct) => service.SetScopesAsync(id, dto, ct);

    [HttpPost("{id:long}/unlock")]
    public Task<UserDto> Unlock(long id, CancellationToken ct) => service.UnlockAsync(id, ct);
}
