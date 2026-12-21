using System.Security.Claims;
using System.Security.Cryptography;
using Dcim.Api.Database.Entities;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;

namespace Dcim.Api.Common.Security;

/// <summary>Signs and describes the API's JWTs (HMAC-SHA256, issuer and audience "dcim").</summary>
public sealed class TokenService(SymmetricSecurityKey key, TimeProvider clock)
{
    public const string Issuer = "dcim";
    public const string Audience = "dcim";

    /// <summary>
    /// The signing key: <c>Auth:JwtKey</c> (base64, at least 32 bytes) if set, else a random key kept in
    /// <c>storage/keys/jwt-signing.key</c> next to the Data Protection keys, so tokens survive a restart.
    /// </summary>
    public static SymmetricSecurityKey LoadKey(IConfiguration config, string storageRoot)
    {
        if (config["Auth:JwtKey"] is { Length: > 0 } configured)
        {
            var bytes = Convert.FromBase64String(configured);
            if (bytes.Length < 32) throw new InvalidOperationException("Auth:JwtKey must be at least 32 bytes (base64).");
            return new SymmetricSecurityKey(bytes);
        }
        var path = Path.Combine(storageRoot, "keys", "jwt-signing.key");
        if (!File.Exists(path))
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            File.WriteAllText(path, Convert.ToBase64String(RandomNumberGenerator.GetBytes(64)));
        }
        return new SymmetricSecurityKey(Convert.FromBase64String(File.ReadAllText(path).Trim()));
    }

    public static TokenValidationParameters Validation(SymmetricSecurityKey key) => new()
    {
        ValidIssuer = Issuer,
        ValidAudience = Audience,
        IssuerSigningKey = key,
        ValidAlgorithms = [SecurityAlgorithms.HmacSha256],
        NameClaimType = ClaimTypes.Name,
        RoleClaimType = ClaimTypes.Role,
        ClockSkew = TimeSpan.FromSeconds(30),
    };

    /// <summary>A token for the user, valid for the session timeout.</summary>
    public (string Token, DateTime ExpiresAt) Issue(User user, TimeSpan lifetime)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        var expires = now + lifetime;
        var claims = new Dictionary<string, object>
        {
            [ClaimTypes.NameIdentifier] = user.Id.ToString(System.Globalization.CultureInfo.InvariantCulture),
            [ClaimTypes.Name] = user.Username,
            [ClaimTypes.Role] = user.Role,
        };
        if (user.MustChangePassword) claims[Policies.MustChangeClaim] = "true";
        var token = new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Issuer = Issuer,
            Audience = Audience,
            Claims = claims,
            IssuedAt = now,
            NotBefore = now,
            Expires = expires,
            SigningCredentials = new SigningCredentials(key, SecurityAlgorithms.HmacSha256),
        });
        return (token, expires);
    }
}
