using Microsoft.AspNetCore.Authorization;

namespace Dcim.Api.Common.Security;

/// <summary>
/// Role policies used on every controller from day one: [Authorize(Policy = Policies.Viewer)].
/// Until phase 15 they are registered as "allow all" (the API has no login and listens on
/// 127.0.0.1 only). Phase 15 replaces <see cref="AddDcimPolicies"/> with real role checks.
/// </summary>
public static class Policies
{
    public const string Viewer = "viewer";   // GET only
    public const string Editor = "editor";   // viewer + create/update/delete assets, placement, power links, ack alarms
    public const string Admin = "admin";     // everything, incl. users, settings, devices, alarm rules

    public static IServiceCollection AddDcimPolicies(this IServiceCollection services)
    {
        services.AddAuthorizationBuilder()
            .AddPolicy(Viewer, p => p.RequireAssertion(_ => true))
            .AddPolicy(Editor, p => p.RequireAssertion(_ => true))
            .AddPolicy(Admin, p => p.RequireAssertion(_ => true));
        return services;
    }
}
