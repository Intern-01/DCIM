using System.Globalization;
using Dcim.Api.Common.Errors;
using Dcim.Api.Database;
using Dcim.Api.Database.Entities;
using Microsoft.EntityFrameworkCore;

namespace Dcim.Api.Modules.Models;

/// <summary>A model of the catalogue. <c>LibraryId</c> is the model of the library that is the same one.</summary>
public record CatalogueModelDto(
    string Key, string Make, string Name, string? PartNumber, string ItemClass, string Mounting, int U, bool FullDepth, double? WeightKg,
    double? WidthMm, double? DepthMm, double? HeightMm, double? NameplateW, int? PsuCount, string? Description, long? LibraryId = null);

/// <summary>The matches to show, and how many there are.</summary>
public record CatalogueResultDto(List<CatalogueModelDto> Items, int Total);

/// <summary>The class is a guess of the catalogue, so it can be changed.</summary>
public record CatalogueImportDto(string Key, string? ItemClass = null);

/// <summary>
/// Ready-made models: Database/catalogue.tsv, made by scripts/build-catalogue.mjs from the NetBox device type library (CC0 1.0).
/// The list comes with the software, so it needs no internet.
/// </summary>
public sealed class ModelCatalogue(IWebHostEnvironment env)
{
    private readonly Lazy<List<CatalogueModelDto>> _all = new(() => Load(Path.Combine(AppContext.BaseDirectory, "Database", "catalogue.tsv"), env.ContentRootPath));

    public IReadOnlyList<CatalogueModelDto> All => _all.Value;

    public CatalogueModelDto? Find(string key) => All.FirstOrDefault(m => m.Key == key);

    /// <summary>Every word has to appear in the make, name, part number or description. The closest names come first.</summary>
    public List<CatalogueModelDto> Search(string? make, string? search)
    {
        var words = (search ?? "").Split(' ', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        var text = string.Join(' ', words);
        return All
            .Where(m => string.IsNullOrWhiteSpace(make) || m.Make.Equals(make.Trim(), StringComparison.OrdinalIgnoreCase))
            .Where(m => words.All(w => $"{m.Make} {m.Name} {m.PartNumber} {m.Description}".Contains(w, StringComparison.OrdinalIgnoreCase)))
            .OrderBy(m => text.Length == 0 ? 0 : Rank(m, text))
            .ToList();
    }

    private static int Rank(CatalogueModelDto m, string text)
    {
        if (Is(m.Name) || Is(m.PartNumber) || Is($"{m.Make} {m.Name}")) return 0;
        if ($" {m.Name} ".Contains($" {text} ", StringComparison.OrdinalIgnoreCase)) return 1;
        return $" {m.Make} {m.Name}".Contains($" {text}", StringComparison.OrdinalIgnoreCase) || m.PartNumber?.StartsWith(text, StringComparison.OrdinalIgnoreCase) == true ? 2 : 3;
        bool Is(string? value) => text.Equals(value, StringComparison.OrdinalIgnoreCase);
    }

    private static List<CatalogueModelDto> Load(string file, string contentRoot)
    {
        if (!File.Exists(file)) file = Path.Combine(contentRoot, "Database", "catalogue.tsv");
        return File.ReadLines(file).Skip(1).Where(l => l.Length > 0).Select(line =>
        {
            var c = line.Split('\t');
            var u = int.Parse(c[4], CultureInfo.InvariantCulture);
            return new CatalogueModelDto(
                $"{c[1]}/{c[2]}".ToLowerInvariant(), c[1], c[2], Text(c[3]), c[0], MountingOf(c[0], u), u, c[5] == "1", Number(c[6]),
                Number(c[7]), Number(c[8]), Number(c[9]), Number(c[10]), (int?)Number(c[11]), Text(c[12]));
        }).ToList();
    }

    public static string MountingOf(string itemClass, int u) => itemClass == ItemClasses.Cabinet ? "free_standing" : u == 0 ? "zero_u" : "rackable";

    private static string? Text(string s) => s.Length == 0 ? null : s;
    private static double? Number(string s) => s.Length == 0 ? null : double.Parse(s, CultureInfo.InvariantCulture);
}

/// <summary>Finds models in the catalogue and brings them into the library.</summary>
public sealed class CatalogueService(DcimDbContext db, ModelCatalogue catalogue, ModelService models)
{
    public const int MaxShown = 100;
    /// <summary>What a rack-mounted model of the catalogue can be.</summary>
    public static readonly string[] Classes = [ItemClasses.Server, ItemClasses.Network, ItemClasses.Storage, ItemClasses.Passive, ItemClasses.RackPdu, ItemClasses.Ups];

    public List<string> Makes() => catalogue.All.Select(m => m.Make).Distinct().ToList();

    public async Task<CatalogueResultDto> SearchAsync(string? make, string? search, CancellationToken ct)
    {
        var found = catalogue.Search(make, search);
        var library = await LibraryAsync(ct);
        return new CatalogueResultDto(found.Take(MaxShown).Select(m => m with { LibraryId = InLibrary(m, library) }).ToList(), found.Count);
    }

    public async Task<ModelDto> ImportAsync(CatalogueImportDto dto, CancellationToken ct)
    {
        var m = catalogue.Find(dto.Key) ?? throw ApiException.Invalid("key", "This model is not in the catalogue.");
        var itemClass = dto.ItemClass ?? m.ItemClass;
        if (itemClass != m.ItemClass && (m.ItemClass == ItemClasses.Cabinet || !Classes.Contains(itemClass)))
            throw ApiException.Invalid("itemClass", "This model cannot be of that class.");
        if (InLibrary(m, await LibraryAsync(ct)) is not null) throw ApiException.Conflict($"{m.Make} {m.Name} is already in the library.");

        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var make = await db.Makes.FirstOrDefaultAsync(x => x.Name.ToLower() == m.Make.ToLower(), ct);
        if (make is null)
        {
            make = new Make { Name = m.Make };
            db.Makes.Add(make);
            await db.SaveChangesAsync(ct);
        }
        var rack = itemClass == ItemClasses.Cabinet;
        var created = await models.CreateAsync(new ModelWriteDto(
            make.Id, m.Name, itemClass, m.Mounting, rack ? null : m.U, m.HeightMm, m.WidthMm, m.DepthMm, m.WeightKg,
            m.NameplateW, null, m.PsuCount, rack ? m.U : null, m.FullDepth, m.PartNumber), null, ct);
        await tx.CommitAsync(ct);
        return created;
    }

    private sealed record LibraryModel(long Id, string Make, string Name, string? PartNumber);

    private Task<List<LibraryModel>> LibraryAsync(CancellationToken ct) =>
        (from m in db.Models.AsNoTracking() join k in db.Makes on m.MakeId equals k.Id select new LibraryModel(m.Id, k.Name, m.Name, m.PartNumber)).ToListAsync(ct);

    /// <summary>The same make, and the same part number or a name that holds the catalogue's ("NetShelter SX 42U AR3300" is AR3300).</summary>
    private static long? InLibrary(CatalogueModelDto m, List<LibraryModel> library) =>
        library.FirstOrDefault(l => l.Make.Equals(m.Make, StringComparison.OrdinalIgnoreCase)
            && ($" {l.Name} ".Contains($" {m.Name} ", StringComparison.OrdinalIgnoreCase)
                || (m.PartNumber is not null && (m.PartNumber.Equals(l.PartNumber, StringComparison.OrdinalIgnoreCase)
                    || $" {l.Name} ".Contains($" {m.PartNumber} ", StringComparison.OrdinalIgnoreCase)))))?.Id;
}
