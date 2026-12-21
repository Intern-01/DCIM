using System.Globalization;
using System.Text.RegularExpressions;
using Dcim.Api.Common;
using Dcim.Api.Common.Errors;
using Dcim.Api.Common.Security;
using Dcim.Api.Database;
using Dcim.Api.Database.Entities;
using Dcim.Api.Modules.Admin;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace Dcim.Api.Modules.Auth;

/// <summary>
/// Sign-in, password change and the users list (plan 15.1–15.4). Passwords are hashed with
/// <see cref="PasswordHasher{TUser}"/>. Lock-out counters and last-login are written with plain SQL so a
/// sign-in leaves one <c>login</c> audit row, not a row per counter.
/// </summary>
public sealed partial class AuthService(
    DcimDbContext db, ICurrentUser current, TokenService tokens, SettingsService settings, TimeProvider clock, ILogger<AuthService> log)
{
    private static readonly PasswordHasher<User> Hasher = new();
    /// <summary>Verified when the user name is unknown, so a wrong name takes as long as a wrong password.</summary>
    private static readonly string DummyHash = Hasher.HashPassword(new User(), "not-a-password-0");
    public const string WrongLogin = "Wrong user name or password.";

    [GeneratedRegex("^[a-z0-9._-]{3,50}$")]
    private static partial Regex UsernamePattern();

    private DateTime Now => clock.GetUtcNow().UtcDateTime;

    private async Task<int> IntSetting(string key, CancellationToken ct) =>
        int.Parse((await settings.GetAsync(key, ct))!, CultureInfo.InvariantCulture);

    public async Task<LoginPageDto> LoginPageAsync(CancellationToken ct) =>
        new(await settings.GetAsync("login_banner", ct), await IntSetting("password_min_length", ct));

    // ------------------------------------------------------------------ sign-in
    public async Task<LoginResultDto> LoginAsync(LoginDto dto, CancellationToken ct)
    {
        var username = dto.Username?.Trim().ToLowerInvariant() ?? "";
        var password = dto.Password ?? "";
        if (username.Length == 0 || password.Length == 0) throw ApiException.Invalid("username", "Enter your user name and password.");

        var user = await db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Username == username, ct);
        if (user is null || user.PasswordHash is null)
        {
            Hasher.VerifyHashedPassword(new User(), DummyHash, password);
            await AuditLoginAsync(null, username, "failed", ct);
            throw new ApiException(401, "Sign-in failed", WrongLogin);
        }
        if (user.LockedUntil is { } until && until > Now)
        {
            await AuditLoginAsync(user.Id, user.Username, "locked", ct);
            throw new ApiException(423, "Account locked", $"Too many wrong passwords. Try again after {until.ToLocalTime():HH:mm}, or ask an administrator to unlock the account.");
        }

        var check = Hasher.VerifyHashedPassword(user, user.PasswordHash, password);
        if (check == PasswordVerificationResult.Failed)
        {
            var attempts = await IntSetting("lockout_attempts", ct);
            var failed = user.FailedLogins + 1;
            DateTime? lockUntil = failed >= attempts ? Now.AddMinutes(await IntSetting("lockout_minutes", ct)) : null;
            await db.Database.ExecuteSqlAsync(
                $"UPDATE users SET failed_logins = {(lockUntil is null ? failed : 0)}, locked_until = {lockUntil} WHERE id = {user.Id}", ct);
            await AuditLoginAsync(user.Id, user.Username, lockUntil is null ? "failed" : "failed, locked", ct);
            if (lockUntil is not null) log.LogWarning("User {User} locked until {Until:u} after {Attempts} wrong passwords", user.Username, lockUntil, attempts);
            throw new ApiException(401, "Sign-in failed", WrongLogin);
        }
        if (!user.IsActive)
        {
            await AuditLoginAsync(user.Id, user.Username, "disabled", ct);
            throw new ApiException(401, "Sign-in failed", "This account is disabled.");
        }

        var rehash = check == PasswordVerificationResult.SuccessRehashNeeded ? Hasher.HashPassword(user, password) : user.PasswordHash;
        await db.Database.ExecuteSqlAsync(
            $"UPDATE users SET failed_logins = 0, locked_until = NULL, last_login_at = {Now}, password_hash = {rehash} WHERE id = {user.Id}", ct);
        user.LastLoginAt = Now;
        await AuditLoginAsync(user.Id, user.Username, null, ct);
        return await ResultAsync(user, ct);
    }

    /// <summary>One <c>login</c> row in the audit log; <paramref name="failure"/> goes in the new value of a failed attempt.</summary>
    private async Task AuditLoginAsync(long? userId, string username, string? failure, CancellationToken ct)
    {
        db.AuditLogs.Add(new AuditLog
        {
            Ts = Now, UserId = userId, Username = username, EntityType = "users",
            EntityId = userId?.ToString(CultureInfo.InvariantCulture), Action = "login",
            Field = failure is null ? null : "result", NewValue = failure, Ip = current.Ip,
        });
        await db.SaveChangesAsync(ct);
    }

    private async Task<LoginResultDto> ResultAsync(User user, CancellationToken ct)
    {
        var minutes = await IntSetting("session_timeout_min", ct);
        var (token, expires) = tokens.Issue(user, TimeSpan.FromMinutes(minutes));
        return new(token, expires, minutes, await ToDtoAsync(user, ct));
    }

    // ------------------------------------------------------------------ the signed-in user
    private async Task<User> CurrentAsync(CancellationToken ct) =>
        current.UserId is { } id && await db.Users.FirstOrDefaultAsync(u => u.Id == id, ct) is { } user
            ? user
            : throw new ApiException(401, "Not signed in", "Sign in again.");

    public async Task<UserDto> MeAsync(CancellationToken ct) => await ToDtoAsync(await CurrentAsync(ct), ct);

    /// <summary>A fresh token while the session is in use (the web app calls it as the token ages). Re-reads role and status.</summary>
    public async Task<LoginResultDto> RefreshAsync(CancellationToken ct)
    {
        var user = await CurrentAsync(ct);
        if (!user.IsActive) throw new ApiException(401, "Not signed in", "This account is disabled.");
        return await ResultAsync(user, ct);
    }

    public async Task<LoginResultDto> ChangePasswordAsync(ChangePasswordDto dto, CancellationToken ct)
    {
        var user = await CurrentAsync(ct);
        if (user.PasswordHash is null || Hasher.VerifyHashedPassword(user, user.PasswordHash, dto.CurrentPassword ?? "") == PasswordVerificationResult.Failed)
            throw ApiException.Invalid("currentPassword", "The current password is wrong.");
        var newPassword = dto.NewPassword ?? "";
        if (newPassword == dto.CurrentPassword) throw ApiException.Invalid("newPassword", "The new password must differ from the current one.");
        await CheckPasswordAsync("newPassword", newPassword, user.Username, ct);

        user.PasswordHash = Hasher.HashPassword(user, newPassword);
        user.MustChangePassword = false;
        user.PasswordChangedAt = Now;
        await db.SaveChangesAsync(ct);
        return await ResultAsync(user, ct);
    }

    /// <summary>Password policy: the minimum length from Settings, at least one letter and one digit, not the user name.</summary>
    private async Task CheckPasswordAsync(string field, string password, string username, CancellationToken ct)
    {
        var min = await IntSetting("password_min_length", ct);
        string? error =
            password.Length < min ? $"At least {min} characters." :
            password.Length > 128 ? "At most 128 characters." :
            !password.Any(char.IsLetter) || !password.Any(char.IsDigit) ? "Use letters and at least one digit." :
            password.Contains(username, StringComparison.OrdinalIgnoreCase) ? "Must not contain the user name." : null;
        if (error is not null) throw ApiException.Invalid(field, error);
    }

    // ------------------------------------------------------------------ users (admin)
    public async Task<List<UserDto>> UsersAsync(CancellationToken ct)
    {
        var users = await db.Users.AsNoTracking().OrderBy(u => u.Username).ToListAsync(ct);
        var scopes = await ScopesAsync(null, ct);
        return users.Select(u => ToDto(u, scopes)).ToList();
    }

    public async Task<UserDto> GetUserAsync(long id, CancellationToken ct) =>
        await ToDtoAsync(await db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == id, ct) ?? throw ApiException.NotFound("User", id), ct);

    public async Task<UserDto> CreateUserAsync(UserWriteDto dto, CancellationToken ct)
    {
        var username = dto.Username?.Trim().ToLowerInvariant() ?? "";
        var errors = new Dictionary<string, string[]>();
        if (!UsernamePattern().IsMatch(username)) errors["username"] = ["3–50 characters: lower-case letters, digits, dot, dash, underscore."];
        else if (await db.Users.AnyAsync(u => u.Username == username, ct)) errors["username"] = ["This user name is taken."];
        CheckFields(dto, errors);
        if (string.IsNullOrEmpty(dto.Password)) errors["password"] = ["Set a first password."];
        if (errors.Count > 0) throw ApiException.Invalid(errors);
        await CheckPasswordAsync("password", dto.Password!, username, ct);

        var user = new User { Username = username, PasswordChangedAt = Now };
        Apply(user, dto);
        user.PasswordHash = Hasher.HashPassword(user, dto.Password!);
        user.MustChangePassword = dto.MustChangePassword;
        db.Users.Add(user);
        await db.SaveChangesAsync(ct);
        return await ToDtoAsync(user, ct);
    }

    public async Task<UserDto> UpdateUserAsync(long id, UserWriteDto dto, CancellationToken ct)
    {
        var user = await db.Users.FirstOrDefaultAsync(u => u.Id == id, ct) ?? throw ApiException.NotFound("User", id);
        var errors = new Dictionary<string, string[]>();
        CheckFields(dto, errors);
        if (errors.Count > 0) throw ApiException.Invalid(errors);
        var demoted = user.Role == Policies.Admin && (dto.Role != Policies.Admin || !dto.IsActive);
        if (id == current.UserId && demoted) throw ApiException.Conflict("You cannot remove your own administrator role or disable your own account.");
        if (demoted && await LastAdminAsync(id, ct)) throw ApiException.Conflict("At least one active administrator must remain.");

        Apply(user, dto);
        if (!string.IsNullOrEmpty(dto.Password))
        {
            await CheckPasswordAsync("password", dto.Password, user.Username, ct);
            user.PasswordHash = Hasher.HashPassword(user, dto.Password);
            user.PasswordChangedAt = Now;
            user.MustChangePassword = dto.MustChangePassword;
            user.FailedLogins = 0;
            user.LockedUntil = null;
        }
        await db.SaveChangesAsync(ct);
        return await ToDtoAsync(user, ct);
    }

    public async Task DeleteUserAsync(long id, CancellationToken ct)
    {
        var user = await db.Users.FirstOrDefaultAsync(u => u.Id == id, ct) ?? throw ApiException.NotFound("User", id);
        if (id == current.UserId) throw ApiException.Conflict("You cannot delete your own account.");
        if (user.Role == Policies.Admin && user.IsActive && await LastAdminAsync(id, ct)) throw ApiException.Conflict("At least one active administrator must remain.");
        db.Users.Remove(user);
        await db.SaveChangesAsync(ct);
    }

    public async Task<UserDto> UnlockAsync(long id, CancellationToken ct)
    {
        var user = await db.Users.FirstOrDefaultAsync(u => u.Id == id, ct) ?? throw ApiException.NotFound("User", id);
        user.FailedLogins = 0;
        user.LockedUntil = null;
        await db.SaveChangesAsync(ct);
        return await ToDtoAsync(user, ct);
    }

    /// <summary>Replaces the user's location scope (empty = every location).</summary>
    public async Task<UserDto> SetScopesAsync(long id, ScopesDto dto, CancellationToken ct)
    {
        var user = await db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == id, ct) ?? throw ApiException.NotFound("User", id);
        var wanted = (dto.LocationIds ?? []).Distinct().ToHashSet();
        var known = await db.Locations.Where(l => wanted.Contains(l.Id)).Select(l => l.Id).ToListAsync(ct);
        if (known.Count != wanted.Count) throw ApiException.Invalid("locationIds", $"Unknown location {string.Join(", ", wanted.Except(known))}.");
        var existing = await db.UserLocationScopes.Where(s => s.UserId == id).ToListAsync(ct);
        db.UserLocationScopes.RemoveRange(existing.Where(s => !wanted.Contains(s.LocationId)));
        foreach (var locationId in wanted.Except(existing.Select(s => s.LocationId)))
            db.UserLocationScopes.Add(new UserLocationScope { UserId = id, LocationId = locationId });
        await db.SaveChangesAsync(ct);
        return await ToDtoAsync(user, ct);
    }

    private Task<bool> LastAdminAsync(long exceptId, CancellationToken ct) =>
        db.Users.AllAsync(u => u.Id == exceptId || u.Role != Policies.Admin || !u.IsActive, ct);

    private static void CheckFields(UserWriteDto dto, Dictionary<string, string[]> errors)
    {
        if (dto.Role is null || !Policies.Roles.Contains(dto.Role)) errors["role"] = ["Must be admin, editor or viewer."];
        if (!string.IsNullOrWhiteSpace(dto.Email) && !System.Net.Mail.MailAddress.TryCreate(dto.Email.Trim(), out _)) errors["email"] = ["Must be an email address."];
        if ((dto.FullName?.Length ?? 0) > 100) errors["fullName"] = ["At most 100 characters."];
        if ((dto.Mobile?.Length ?? 0) > 30) errors["mobile"] = ["At most 30 characters."];
    }

    private static void Apply(User user, UserWriteDto dto)
    {
        user.FullName = string.IsNullOrWhiteSpace(dto.FullName) ? null : dto.FullName.Trim();
        user.Email = string.IsNullOrWhiteSpace(dto.Email) ? null : dto.Email.Trim();
        user.Mobile = string.IsNullOrWhiteSpace(dto.Mobile) ? null : dto.Mobile.Trim();
        user.Role = dto.Role!;
        user.IsActive = dto.IsActive;
    }

    private async Task<ILookup<long, LocationScopeDto>> ScopesAsync(long? userId, CancellationToken ct)
    {
        var rows = await db.UserLocationScopes.AsNoTracking().Where(s => userId == null || s.UserId == userId).ToListAsync(ct);
        var index = await LocationIndex.LoadAsync(db, ct);
        return rows.ToLookup(s => s.UserId, s => new LocationScopeDto(s.LocationId, index.Path(s.LocationId)));
    }

    private async Task<UserDto> ToDtoAsync(User user, CancellationToken ct) => ToDto(user, await ScopesAsync(user.Id, ct));

    private UserDto ToDto(User u, ILookup<long, LocationScopeDto> scopes) => new(
        u.Id, u.Username, u.FullName, u.Email, u.Mobile, u.Role, u.IsActive, u.MustChangePassword, u.LastLoginAt,
        u.LockedUntil is { } until && until > Now ? until : null, u.PasswordChangedAt,
        scopes[u.Id].OrderBy(s => s.Path, StringComparer.Ordinal).ToList());

    // ------------------------------------------------------------------ first start
    /// <summary>
    /// With no administrator at all, creates <c>admin</c> with the password from <c>DCIM_ADMIN_PASSWORD</c>
    /// (default <c>ChangeMe!123</c>, for development) that must be changed at the first sign-in.
    /// </summary>
    public static async Task EnsureAdminAsync(DcimDbContext db, IConfiguration config, ILogger log, CancellationToken ct)
    {
        if (await db.Users.AnyAsync(u => u.Role == Policies.Admin, ct)) return;
        var password = config["DCIM_ADMIN_PASSWORD"] is { Length: > 0 } p ? p : "ChangeMe!123";
        var admin = new User { Username = "admin", FullName = "Administrator", Role = Policies.Admin, MustChangePassword = true };
        admin.PasswordHash = Hasher.HashPassword(admin, password);
        db.Users.Add(admin);
        await db.SaveChangesAsync(ct);
        log.LogWarning("Created user admin with the {Source} password; it must be changed at the first sign-in",
            config["DCIM_ADMIN_PASSWORD"] is { Length: > 0 } ? "DCIM_ADMIN_PASSWORD" : "default");
    }
}

/// <summary>Creates the first administrator when the API starts against a database without one.</summary>
public sealed class AuthSeeder(IServiceProvider services, IConfiguration config, ILogger<AuthSeeder> log) : IHostedService
{
    public async Task StartAsync(CancellationToken ct)
    {
        await using var scope = services.CreateAsyncScope();
        try { await AuthService.EnsureAdminAsync(scope.ServiceProvider.GetRequiredService<DcimDbContext>(), config, log, ct); }
        catch (Exception e) when (e is Npgsql.NpgsqlException or InvalidOperationException) { log.LogError(e, "Could not check for the first administrator"); }
    }

    public Task StopAsync(CancellationToken ct) => Task.CompletedTask;
}
