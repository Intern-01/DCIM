using Dcim.Api.Common.Errors;
using Dcim.Api.Common.Files;
using Dcim.Api.Common.Security;
using Dcim.Api.Database;
using Dcim.Api.Database.Entities;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.EntityFrameworkCore;
using Microsoft.Net.Http.Headers;

namespace Dcim.Api.Modules.Assets;

/// <summary>Files attached to items: photos, datasheets, manuals, warranties (≤ 20 MB each).</summary>
public sealed class AttachmentService(DcimDbContext db, IFileStorage files, ICurrentUser user)
{
    public const long MaxBytes = 20 * 1024 * 1024;
    private static readonly FileExtensionContentTypeProvider Types = new();
    private static readonly string[] Kinds = ["photo", "datasheet", "manual", "warranty", "other"];

    public async Task<List<AttachmentDto>> ListAsync(long itemId, CancellationToken ct)
    {
        if (!await db.Items.AnyAsync(i => i.Id == itemId, ct)) throw ApiException.NotFound("Item", itemId);
        return await db.Attachments.AsNoTracking().Where(a => a.OwnerType == "item" && a.OwnerId == itemId).OrderByDescending(a => a.CreatedAt)
            .Select(a => new AttachmentDto(a.Id, a.FileName, a.ContentType, a.SizeBytes, a.Kind, a.Description, a.UploadedBy, a.CreatedAt))
            .ToListAsync(ct);
    }

    public async Task<AttachmentDto> UploadAsync(long itemId, IFormFile file, string kind, string? description, CancellationToken ct)
    {
        if (!await db.Items.AnyAsync(i => i.Id == itemId, ct)) throw ApiException.NotFound("Item", itemId);
        if (!Kinds.Contains(kind)) throw ApiException.Invalid("kind", "Kind must be photo, datasheet, manual, warranty or other.");
        if (file.Length == 0) throw ApiException.Invalid("file", "The file is empty.");
        if (file.Length > MaxBytes) throw ApiException.Invalid("file", "Attachments can be at most 20 MB.");

        var fileName = Path.GetFileName(file.FileName);
        await using var stream = file.OpenReadStream();
        var path = await files.SaveAsync("attachments", fileName, stream, ct);
        var a = new Attachment
        {
            OwnerType = "item", OwnerId = itemId, FileName = fileName, StoredPath = path, ContentType = ContentTypeFor(fileName, file.ContentType),
            SizeBytes = file.Length, Kind = kind, Description = description, UploadedBy = user.Username,
        };
        db.Attachments.Add(a);
        try { await db.SaveChangesAsync(ct); }
        catch { files.Delete(path); throw; }
        return new AttachmentDto(a.Id, a.FileName, a.ContentType, a.SizeBytes, a.Kind, a.Description, a.UploadedBy, a.CreatedAt);
    }

    public async Task<(Stream Stream, string ContentType, string FileName)> OpenAsync(long id, CancellationToken ct)
    {
        var a = await db.Attachments.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw ApiException.NotFound("Attachment", id);
        if (!files.Exists(a.StoredPath)) throw ApiException.NotFound("File of attachment", id);
        return (files.OpenRead(a.StoredPath), ContentTypeFor(a.FileName, a.ContentType), a.FileName);
    }

    public async Task DeleteAsync(long id, CancellationToken ct)
    {
        var a = await db.Attachments.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw ApiException.NotFound("Attachment", id);
        db.Attachments.Remove(a);
        await db.SaveChangesAsync(ct);
        files.Delete(a.StoredPath);
    }

    /// <summary>The browser's content type if it is valid, else one from the file extension.</summary>
    private static string ContentTypeFor(string fileName, string? given) =>
        !string.IsNullOrWhiteSpace(given) && MediaTypeHeaderValue.TryParse(given, out _) ? given
        : Types.TryGetContentType(fileName, out var t) ? t : "application/octet-stream";
}
