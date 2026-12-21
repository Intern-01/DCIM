using Dcim.Api.Database;
using Microsoft.EntityFrameworkCore;

namespace Dcim.Api.Common.Security;

/// <summary>
/// The locations the signed-in user may see: their scope locations and everything below them.
/// No scope rows (or no login, as in background services) = every location.
/// </summary>
public sealed class LocationScope(DcimDbContext db, ICurrentUser user)
{
    private HashSet<long>? _allowed;
    private bool _loaded;

    /// <summary>null = all locations.</summary>
    public async Task<HashSet<long>?> AllowedAsync(CancellationToken ct)
    {
        if (_loaded) return _allowed;
        _loaded = true;
        if (user.UserId is not { } id) return _allowed = null;
        var roots = await db.UserLocationScopes.AsNoTracking().Where(s => s.UserId == id).Select(s => s.LocationId).ToListAsync(ct);
        if (roots.Count == 0) return _allowed = null;
        var index = await LocationIndex.LoadAsync(db, ct);
        _allowed = [];
        foreach (var root in roots) _allowed.UnionWith(index.SelfAndDescendants(root));
        return _allowed;
    }

    /// <summary>The locations a list filtered on <paramref name="locationId"/> may show (null = all).</summary>
    public async Task<HashSet<long>?> NarrowAsync(long? locationId, CancellationToken ct)
    {
        var allowed = await AllowedAsync(ct);
        if (locationId is not { } id) return allowed;
        var index = await LocationIndex.LoadAsync(db, ct);
        var below = index.SelfAndDescendants(id);
        if (allowed is not null) below.IntersectWith(allowed);
        return below;
    }

    /// <summary>404 for a location outside the user's scope (the same answer as a location that does not exist).</summary>
    public async Task EnsureVisibleAsync(long? locationId, string what, object id, CancellationToken ct)
    {
        if (locationId is null) return;
        var allowed = await AllowedAsync(ct);
        if (allowed is not null && !allowed.Contains(locationId.Value)) throw Errors.ApiException.NotFound(what, id);
    }
}
