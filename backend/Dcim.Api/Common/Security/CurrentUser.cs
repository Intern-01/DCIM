using System.Security.Claims;

namespace Dcim.Api.Common.Security;

/// <summary>Who is making the request. Until logins exist (phase 15) everyone is "system".</summary>
public interface ICurrentUser
{
    long? UserId { get; }
    string Username { get; }
    string? Ip { get; }
}

public sealed class HttpCurrentUser(IHttpContextAccessor accessor) : ICurrentUser
{
    public const string SystemUsername = "system";

    private ClaimsPrincipal? Principal => accessor.HttpContext?.User;

    public long? UserId =>
        long.TryParse(Principal?.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;

    public string Username =>
        Principal?.Identity is { IsAuthenticated: true, Name: { Length: > 0 } name } ? name : SystemUsername;

    public string? Ip => accessor.HttpContext?.Connection.RemoteIpAddress?.ToString();
}
