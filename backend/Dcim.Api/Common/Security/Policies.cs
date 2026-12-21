using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;

namespace Dcim.Api.Common.Security;

/// <summary>
/// Role policies on every controller: [Authorize(Policy = Policies.Viewer)]. viewer = GET only;
/// editor = viewer + assets, placement, power links, acknowledge alarms; admin = everything incl.
/// users, settings, devices, alarm rules. Every endpoint without its own attribute needs a login.
/// </summary>
public static class Policies
{
    public const string Viewer = "viewer";
    public const string Editor = "editor";
    public const string Admin = "admin";

    public static readonly string[] Roles = [Admin, Editor, Viewer];

    /// <summary>Claim on a token issued while the password must still be changed.</summary>
    public const string MustChangeClaim = "dcim:must_change_password";

    public static IServiceCollection AddDcimPolicies(this IServiceCollection services)
    {
        services.AddAuthorizationBuilder()
            .SetFallbackPolicy(new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build())
            .AddPolicy(Viewer, p => p.RequireAuthenticatedUser().RequireRole(Viewer, Editor, Admin))
            .AddPolicy(Editor, p => p.RequireAuthenticatedUser().RequireRole(Editor, Admin))
            .AddPolicy(Admin, p => p.RequireAuthenticatedUser().RequireRole(Admin));
        return services;
    }

    /// <summary>
    /// A token issued with "must change password" opens only the auth endpoints (me, change-password,
    /// refresh, logout); everything else answers 403 until the password is changed.
    /// </summary>
    public static IApplicationBuilder UseMustChangePassword(this IApplicationBuilder app) =>
        app.Use(async (context, next) =>
        {
            if (context.User.HasClaim(MustChangeClaim, "true") && !context.Request.Path.StartsWithSegments("/api/auth"))
            {
                context.Response.StatusCode = StatusCodes.Status403Forbidden;
                await context.Response.WriteAsJsonAsync(new
                {
                    type = "https://tools.ietf.org/html/rfc9110#section-15.5.4",
                    title = "Password change required",
                    status = 403,
                    detail = "Change your password before using DCIM.",
                }, options: null, contentType: "application/problem+json");
                return;
            }
            await next();
        });

    public static bool IsAdmin(this ClaimsPrincipal user) => user.IsInRole(Admin);
}
