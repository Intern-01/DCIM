namespace Dcim.Api.Common.Files;

/// <summary>
/// Stores uploaded files (images, attachments, floor plan backgrounds) on disk under
/// backend/Dcim.Api/storage/ (git-ignored). The database keeps the relative path returned by SaveAsync.
/// </summary>
public interface IFileStorage
{
    Task<string> SaveAsync(string category, string originalFileName, Stream content, CancellationToken ct = default);
    Stream OpenRead(string relativePath);
    bool Exists(string relativePath);
    void Delete(string relativePath);
}

public sealed class DiskFileStorage : IFileStorage
{
    private static readonly HashSet<string> Categories = ["attachments", "models", "floorplans", "exports"];
    private readonly string _root;

    public DiskFileStorage(IConfiguration config, IWebHostEnvironment env)
    {
        _root = Path.GetFullPath(config["Storage:Root"] is { Length: > 0 } r
            ? Path.Combine(env.ContentRootPath, r)
            : Path.Combine(env.ContentRootPath, "storage"));
        Directory.CreateDirectory(_root);
    }

    public string Root => _root;

    public async Task<string> SaveAsync(string category, string originalFileName, Stream content, CancellationToken ct = default)
    {
        if (!Categories.Contains(category)) throw new ArgumentException($"Unknown storage category '{category}'.", nameof(category));
        var ext = Path.GetExtension(originalFileName).ToLowerInvariant();
        if (ext.Length > 10 || ext.Any(c => !char.IsLetterOrDigit(c) && c != '.')) ext = "";
        var relative = Path.Combine(category, DateTime.UtcNow.ToString("yyyy"), $"{Guid.NewGuid():N}{ext}").Replace('\\', '/');
        var full = Resolve(relative);
        Directory.CreateDirectory(Path.GetDirectoryName(full)!);
        await using var file = File.Create(full);
        await content.CopyToAsync(file, ct);
        return relative;
    }

    public Stream OpenRead(string relativePath) => File.OpenRead(Resolve(relativePath));

    public bool Exists(string relativePath) => File.Exists(Resolve(relativePath));

    public void Delete(string relativePath)
    {
        var full = Resolve(relativePath);
        if (File.Exists(full)) File.Delete(full);
    }

    /// <summary>Maps a stored relative path to disk and refuses anything outside the storage root.</summary>
    private string Resolve(string relativePath)
    {
        var full = Path.GetFullPath(Path.Combine(_root, relativePath));
        if (!full.StartsWith(_root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
            throw new UnauthorizedAccessException("Path is outside the storage folder.");
        return full;
    }
}
