namespace Dcim.Api.Modules.Auth;

public record LoginDto(string? Username, string? Password);

public record LocationScopeDto(long LocationId, string Path);

public record UserDto(
    long Id, string Username, string? FullName, string? Email, string? Mobile, string Role, bool IsActive,
    bool MustChangePassword, DateTime? LastLoginAt, DateTime? LockedUntil, DateTime? PasswordChangedAt, IReadOnlyList<LocationScopeDto> Scopes);

public record LoginResultDto(string Token, DateTime ExpiresAt, int SessionMinutes, UserDto User);

public record ChangePasswordDto(string? CurrentPassword, string? NewPassword);

public record LoginPageDto(string? Banner, int PasswordMinLength);

public record UserWriteDto(
    string? Username, string? FullName, string? Email, string? Mobile, string? Role, bool IsActive,
    string? Password, bool MustChangePassword);

public record ScopesDto(IReadOnlyList<long> LocationIds);
