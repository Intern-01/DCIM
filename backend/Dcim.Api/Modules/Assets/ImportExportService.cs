using System.Globalization;
using System.Text;
using System.Text.Json;
using ClosedXML.Excel;
using Dcim.Api.Common.Errors;
using Dcim.Api.Database;
using Dcim.Api.Database.Entities;
using Dcim.Api.Modules.FloorPlans;
using Microsoft.EntityFrameworkCore;

namespace Dcim.Api.Modules.Assets;

public record ImportErrorDto(string Sheet, int Row, string? Field, string Message);
public record ImportResultDto(bool DryRun, bool Committed, int Rows, int Valid, List<ImportErrorDto> Errors);

/// <summary>
/// Excel template with one sheet per class group, import with dry-run (row-level errors) and
/// all-or-nothing commit, export to xlsx/csv. Same columns everywhere so an export can be re-imported.
/// </summary>
public sealed class ImportExportService(DcimDbContext db, ItemService items)
{
    public const int MaxExportRows = 50_000;

    private static readonly (string Sheet, string[] Classes)[] Groups =
    [
        ("Racks", [ItemClasses.Cabinet]),
        ("IT equipment", [ItemClasses.Server, ItemClasses.Network, ItemClasses.Storage, ItemClasses.Passive]),
        ("Power", [ItemClasses.RackPdu, ItemClasses.FloorPdu, ItemClasses.Ups, ItemClasses.Generator]),
        ("Cooling and sensors", [ItemClasses.Crac, ItemClasses.Sensor]),
    ];

    /// <summary>Column headers. A trailing * marks a required column.</summary>
    private static readonly string[] Columns =
    [
        "Name*", "Class*", "Make*", "Model*", "Location*", "Rack", "U position", "Face", "Rails", "Zero-U side", "Status",
        "Alias", "Serial no", "Asset tag", "Hostname", "Mgmt IP", "Function", "Owner", "Department", "Customer", "Vendor",
        "PO no", "Purchase date", "Install date", "Warranty expiry", "Budgeted W", "Row", "Power limit kW", "Max weight kg",
        "Width mm", "Depth mm", "Height mm", "Notes",
    ];

    private const string CustomPrefix = "CF: ";

    /// <summary>Class as written in files: a cabinet is a "rack" on every screen. Import also takes the stored name, used by older files.</summary>
    private static string FileClass(string itemClass) => itemClass == ItemClasses.Cabinet ? "rack" : itemClass;

    // ================================================================ template
    public async Task<byte[]> TemplateAsync(CancellationToken ct)
    {
        using var wb = new XLWorkbook();
        var defs = await db.CustomFieldDefs.AsNoTracking().OrderBy(d => d.DisplayOrder).ToListAsync(ct);
        var lists = await ListsAsync(ct);

        var readMe = wb.AddWorksheet("Read me");
        readMe.Cell(1, 1).Value = "DCIM item import";
        readMe.Cell(1, 1).Style.Font.SetBold().Font.SetFontSize(14);
        string[] notes =
        [
            "Fill one row per item on the sheet for its class group. Columns marked * are required.",
            "Make and Model must exist in the models library; Location is the exact location name (a room).",
            "Rack = name of a rack in the same location (it can be created earlier in this file). U position = lowest U the item uses.",
            "Width, depth and height: floor equipment only (racks, UPS, floor PDUs, CRACs, generators), when it differs from its model. Leave empty to use the size of the model.",
            "Dates as yyyy-MM-dd. Status: planned, installed, powered_off, storage, archived (default planned).",
            "Upload with 'Check only' first: nothing is saved and every problem is listed with its sheet and row.",
            "A real import saves all rows or none: if any row has an error, nothing is saved.",
        ];
        for (var i = 0; i < notes.Length; i++) readMe.Cell(3 + i, 1).Value = notes[i];
        readMe.Column(1).Width = 120;

        foreach (var (sheet, classes) in Groups)
        {
            var ws = wb.AddWorksheet(sheet);
            var headers = Columns.Concat(defs.Where(d => d.ItemClasses.Length == 0 || d.ItemClasses.Intersect(classes).Any())
                .Select(d => CustomPrefix + d.Label + (d.IsRequired ? "*" : ""))).ToList();
            WriteHeader(ws, headers);
            ws.Range(2, 2, 1000, 2).CreateDataValidation().List(string.Join(",", classes.Select(FileClass)));
            ws.Range(2, 11, 1000, 11).CreateDataValidation().List(string.Join(",", ItemStatuses.All));
            ws.Range(2, 8, 1000, 8).CreateDataValidation().List("front,back");
        }

        var lw = wb.AddWorksheet("Lists");
        WriteHeader(lw, ["Make", "Model", "Class", "Location"]);
        for (var i = 0; i < lists.Models.Count; i++)
        {
            lw.Cell(i + 2, 1).Value = lists.Models[i].Make;
            lw.Cell(i + 2, 2).Value = lists.Models[i].Model;
            lw.Cell(i + 2, 3).Value = FileClass(lists.Models[i].Class);
        }
        for (var i = 0; i < lists.Locations.Count; i++) lw.Cell(i + 2, 4).Value = lists.Locations[i];
        lw.Columns().AdjustToContents();
        return Save(wb);
    }

    // ================================================================ export
    public async Task<(byte[] Bytes, string ContentType, string FileName)> ExportAsync(ItemFilter filter, string format, CancellationToken ct)
    {
        var list = await items.AllAsync(filter, MaxExportRows, ct);
        var ids = list.Select(i => i.Id).ToList();
        var full = await db.Items.AsNoTracking().Where(i => ids.Contains(i.Id)).ToDictionaryAsync(i => i.Id, ct);
        var cabs = await (from c in db.CabinetDetails.AsNoTracking()
                          join r0 in db.Rows on c.RowId equals r0.Id into rj
                          from r in rj.DefaultIfEmpty()
                          where ids.Contains(c.ItemId)
                          select new { c.ItemId, RowName = r.Name, c.PowerLimitKw, c.MaxWeightKg }).ToDictionaryAsync(c => c.ItemId, ct);
        var locNames = await db.Locations.AsNoTracking().ToDictionaryAsync(l => l.Id, l => l.Name, ct);
        var defs = await db.CustomFieldDefs.AsNoTracking().OrderBy(d => d.DisplayOrder).ToListAsync(ct);

        var headers = new List<string> { "Id" };
        headers.AddRange(Columns.Select(c => c.TrimEnd('*')));
        headers.AddRange(defs.Select(d => CustomPrefix + d.Label));
        headers.Add("Location path");

        var rows = list.Select(l =>
        {
            var i = full[l.Id];
            cabs.TryGetValue(l.Id, out var cab);
            var custom = JsonDocument.Parse(i.CustomFields).RootElement;
            var cells = new List<object?>
            {
                i.Id, i.Name, FileClass(i.ItemClass), l.MakeName, l.ModelName, locNames.GetValueOrDefault(i.LocationId), l.CabinetName, i.UPosition, i.Face,
                i.Rails, i.ZeroUSide, i.Status, i.Alias, i.SerialNo, i.AssetTag, i.Hostname, i.MgmtIp, i.Function, i.Owner, i.Department,
                i.Customer, i.Vendor, i.PoNo, i.PurchaseDate, i.InstallDate, i.WarrantyExpiry, i.BudgetedW, cab?.RowName, cab?.PowerLimitKw, cab?.MaxWeightKg,
                i.WidthMm, i.DepthMm, i.HeightMm, i.Notes,
            };
            foreach (var d in defs)
                cells.Add(custom.TryGetProperty(d.Id.ToString(CultureInfo.InvariantCulture), out var v)
                    ? v.ValueKind == JsonValueKind.Array ? string.Join(";", v.EnumerateArray().Select(x => x.ToString())) : v.ToString()
                    : null);
            cells.Add(l.LocationPath);
            return cells;
        }).ToList();

        var stamp = DateTime.UtcNow.ToString("yyyyMMdd-HHmm", CultureInfo.InvariantCulture);
        if (format == "csv")
        {
            var sb = new StringBuilder();
            sb.AppendLine(string.Join(",", headers.Select(Csv)));
            foreach (var r in rows) sb.AppendLine(string.Join(",", r.Select(c => Csv(Text(c)))));
            return (Encoding.UTF8.GetPreamble().Concat(Encoding.UTF8.GetBytes(sb.ToString())).ToArray(), "text/csv", $"dcim-items-{stamp}.csv");
        }

        using var wb = new XLWorkbook();
        var ws = wb.AddWorksheet("Items");
        WriteHeader(ws, headers);
        for (var r = 0; r < rows.Count; r++)
            for (var c = 0; c < rows[r].Count; c++)
                ws.Cell(r + 2, c + 1).Value = rows[r][c] switch
                {
                    null => Blank.Value,
                    long n => n, int n => n, double d => d,
                    DateOnly d => d.ToDateTime(TimeOnly.MinValue),
                    var o => o.ToString(),
                };
        foreach (var dateCol in new[] { 24, 25, 26 }) ws.Column(dateCol).Style.DateFormat.Format = "yyyy-mm-dd";
        ws.Columns().AdjustToContents(1, Math.Min(rows.Count + 1, 200));
        return (Save(wb), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", $"dcim-items-{stamp}.xlsx");
    }

    // ================================================================ import
    public async Task<ImportResultDto> ImportAsync(Stream file, string fileName, bool dryRun, CancellationToken ct)
    {
        var rows = fileName.EndsWith(".csv", StringComparison.OrdinalIgnoreCase) ? ReadCsv(file) : ReadXlsx(file);
        var errors = new List<ImportErrorDto>();
        var models = await (from m in db.Models.AsNoTracking() join k in db.Makes on m.MakeId equals k.Id
                            select new { m.Id, Make = k.Name, m.Name }).ToListAsync(ct);
        var modelIds = models.ToDictionary(m => (m.Make.ToLowerInvariant(), m.Name.ToLowerInvariant()), m => m.Id);
        var locations = (await db.Locations.AsNoTracking().Select(l => new { l.Id, l.Name }).ToListAsync(ct))
            .ToDictionary(l => l.Name.ToLowerInvariant(), l => l.Id);
        var defs = await db.CustomFieldDefs.AsNoTracking().ToListAsync(ct);
        var valid = 0;

        await using var tx = await db.Database.BeginTransactionAsync(ct);
        foreach (var row in rows)
        {
            ItemWriteDto dto;
            try { dto = await ToDtoAsync(row, modelIds, locations, defs, ct); }
            catch (ApiException e) { AddErrors(errors, row, e); continue; }

            await tx.CreateSavepointAsync("row", ct);
            try
            {
                await items.CreateIdAsync(dto, ct);
                await tx.ReleaseSavepointAsync("row", ct);
                valid++;
            }
            catch (Exception e) when (e is ApiException or DbUpdateException)
            {
                await tx.RollbackToSavepointAsync("row", ct);
                db.ChangeTracker.Clear();
                AddErrors(errors, row, e as ApiException ?? new ApiException(409, "Conflict", e.InnerException?.Message ?? e.Message));
            }
        }

        var commit = !dryRun && errors.Count == 0 && rows.Count > 0;
        if (commit) await tx.CommitAsync(ct);
        else await tx.RollbackAsync(ct);
        db.ChangeTracker.Clear();
        return new ImportResultDto(dryRun, commit, rows.Count, valid, errors);
    }

    private async Task<ItemWriteDto> ToDtoAsync(ImportRow row, Dictionary<(string, string), long> modelIds,
        Dictionary<string, long> locations, List<CustomFieldDef> defs, CancellationToken ct)
    {
        var errs = new Dictionary<string, string[]>();
        string? Get(string col) => row.Values.TryGetValue(col, out var v) && !string.IsNullOrWhiteSpace(v) ? v.Trim() : null;
        void Err(string col, string msg) => errs[col] = [msg];

        var cls = Get("Class") ?? (row.Sheet is "Racks" or "Cabinets" ? ItemClasses.Cabinet : null);
        if (string.Equals(cls, "rack", StringComparison.OrdinalIgnoreCase)) cls = ItemClasses.Cabinet;
        if (cls is null) Err("Class", "Class is required.");
        long? modelId = null;
        if (Get("Make") is not { } make || Get("Model") is not { } modelName) Err("Model", "Make and Model are required.");
        else if (!modelIds.TryGetValue((make.ToLowerInvariant(), modelName.ToLowerInvariant()), out var mid)) Err("Model", $"Model '{make} {modelName}' is not in the models library.");
        else modelId = mid;

        long? locationId = null;
        if (Get("Location") is not { } locName) Err("Location", "Location is required.");
        else if (!locations.TryGetValue(locName.ToLowerInvariant(), out var lid)) Err("Location", $"Location '{locName}' does not exist.");
        else locationId = lid;

        long? cabinetId = null;
        if (Get("Rack") is { } cabName && locationId is not null)
        {
            cabinetId = await db.Items.Where(i => i.LocationId == locationId && i.ItemClass == ItemClasses.Cabinet && i.Name.ToLower() == cabName.ToLower())
                .Select(i => (long?)i.Id).FirstOrDefaultAsync(ct);
            if (cabinetId is null) Err("Rack", $"Rack '{cabName}' was not found in {Get("Location")}.");
        }

        long? rowId = null;
        if (Get("Row") is { } rowName && locationId is not null)
        {
            rowId = await db.Rows.Where(r => r.RoomId == locationId && r.Name.ToLower() == rowName.ToLower()).Select(r => (long?)r.Id).FirstOrDefaultAsync(ct);
            if (rowId is null) Err("Row", $"Row '{rowName}' does not exist in {Get("Location")}.");
        }

        int? Int(string col) { var v = Get(col); if (v is null) return null; if (int.TryParse(v, NumberStyles.Integer, CultureInfo.InvariantCulture, out var n)) return n; Err(col, $"{col} must be a whole number."); return null; }
        double? Num(string col) { var v = Get(col); if (v is null) return null; if (double.TryParse(v, NumberStyles.Float, CultureInfo.InvariantCulture, out var n)) return n; Err(col, $"{col} must be a number."); return null; }
        DateOnly? Date(string col)
        {
            var v = Get(col);
            if (v is null) return null;
            if (DateOnly.TryParseExact(v, ["yyyy-MM-dd", "d-MMM-yyyy", "dd-MMM-yyyy", "d/M/yyyy"], CultureInfo.InvariantCulture, DateTimeStyles.None, out var d)) return d;
            Err(col, $"{col} must be a date (yyyy-MM-dd)."); return null;
        }

        var custom = new Dictionary<string, JsonElement>();
        foreach (var d in defs)
        {
            if (Get(CustomPrefix + d.Label) is not { } raw) continue;
            object value = d.FieldType switch
            {
                "multiselect" => raw.Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries),
                "checkbox" => raw.ToLowerInvariant() is "true" or "yes" or "1" or "y",
                _ => raw,
            };
            custom[d.Id.ToString(CultureInfo.InvariantCulture)] = JsonSerializer.SerializeToElement(value);
        }

        var isCabinet = cls == ItemClasses.Cabinet;
        var limit = Num("Power limit kW");
        var size = new SizeDto(Num("Width mm"), Num("Depth mm"), Num("Height mm"));
        var weight = Num("Max weight kg");
        var dto = new ItemWriteDto
        {
            Name = Get("Name") ?? "", ItemClass = cls ?? "", ModelId = modelId, LocationId = locationId, CabinetId = cabinetId,
            UPosition = Int("U position"), Face = Get("Face")?.ToLowerInvariant(), Rails = Get("Rails")?.ToLowerInvariant(),
            ZeroUSide = Get("Zero-U side")?.ToLowerInvariant(), Status = Get("Status")?.ToLowerInvariant() ?? ItemStatuses.Planned,
            Alias = Get("Alias"), SerialNo = Get("Serial no"), AssetTag = Get("Asset tag"), Hostname = Get("Hostname"), MgmtIp = Get("Mgmt IP"),
            Function = Get("Function"), Owner = Get("Owner"), Department = Get("Department"), Customer = Get("Customer"), Vendor = Get("Vendor"),
            PoNo = Get("PO no"), PurchaseDate = Date("Purchase date"), InstallDate = Date("Install date"), WarrantyExpiry = Date("Warranty expiry"),
            BudgetedW = Num("Budgeted W"), CustomFields = custom, Size = size, Notes = Get("Notes"),
            Cabinet = isCabinet ? new CabinetWriteDto(rowId, weight, limit) : null,
        };
        if (!isCabinet && (rowId is not null || limit is not null || weight is not null)) Err("Row", "Row, power limit and max weight only apply to racks.");
        if (cls is not null && !(FloorPlanGeometry.IsPlaceable(cls) && FloorPlanGeometry.TakesTiles(cls)) && size != new SizeDto())
            Err("Width mm", "Only floor equipment can have its own size. For other items set it on the model.");
        if (errs.Count > 0) throw ApiException.Invalid(errs);
        return dto;
    }

    private static void AddErrors(List<ImportErrorDto> errors, ImportRow row, ApiException e)
    {
        if (e.Errors is { Count: > 0 })
            foreach (var (field, msgs) in e.Errors)
                foreach (var m in msgs) errors.Add(new ImportErrorDto(row.Sheet, row.Number, ColumnOf(field), m));
        else errors.Add(new ImportErrorDto(row.Sheet, row.Number, null, e.Detail ?? e.Title));
    }

    /// <summary>File column of a field the item rules refused.</summary>
    private static string ColumnOf(string field) => field switch
    {
        "cabinetId" => "Rack",
        "assetTag" => "Asset tag",
        "cabinet.rowId" => "Row",
        "cabinet.powerLimitKw" => "Power limit kW",
        "cabinet.maxWeightKg" => "Max weight kg",
        "size.widthMm" => "Width mm",
        "size.depthMm" => "Depth mm",
        "size.heightMm" => "Height mm",
        _ => field,
    };

    // ================================================================ readers
    private sealed record ImportRow(string Sheet, int Number, Dictionary<string, string> Values);

    private static List<ImportRow> ReadXlsx(Stream file)
    {
        XLWorkbook wb;
        try { wb = new XLWorkbook(file); }
        catch (Exception) { throw ApiException.Invalid("file", "The file is not a valid .xlsx workbook."); }
        using var _ = wb;
        var rows = new List<ImportRow>();
        foreach (var ws in wb.Worksheets.Where(w => w.Name is not ("Read me" or "Lists")))
        {
            var used = ws.RangeUsed();
            if (used is null) continue;
            var headers = used.FirstRow().Cells().Select(c => NormalizeHeader(c.GetString())).ToList();
            foreach (var r in used.RowsUsed().Skip(1))
            {
                var values = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                for (var c = 0; c < headers.Count; c++)
                {
                    var cell = r.Cell(c + 1);
                    values[headers[c]] = cell.DataType == XLDataType.DateTime
                        ? cell.GetDateTime().ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)
                        : cell.DataType == XLDataType.Number ? cell.GetDouble().ToString(CultureInfo.InvariantCulture) : cell.GetString();
                }
                if (values.Values.All(string.IsNullOrWhiteSpace)) continue;
                rows.Add(new ImportRow(ws.Name, r.RowNumber(), values));
            }
        }
        return rows;
    }

    private static List<ImportRow> ReadCsv(Stream file)
    {
        using var reader = new StreamReader(file, Encoding.UTF8, detectEncodingFromByteOrderMarks: true);
        var records = ParseCsv(reader.ReadToEnd());
        if (records.Count == 0) return [];
        var headers = records[0].Select(NormalizeHeader).ToList();
        var rows = new List<ImportRow>();
        for (var i = 1; i < records.Count; i++)
        {
            var values = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            for (var c = 0; c < headers.Count; c++) values[headers[c]] = c < records[i].Count ? records[i][c] : "";
            if (values.Values.All(string.IsNullOrWhiteSpace)) continue;
            rows.Add(new ImportRow("CSV", i + 1, values));
        }
        return rows;
    }

    /// <summary>RFC 4180: commas, quoted fields with "" escapes and line breaks.</summary>
    public static List<List<string>> ParseCsv(string text)
    {
        var records = new List<List<string>>();
        var record = new List<string>();
        var field = new StringBuilder();
        var quoted = false;
        for (var i = 0; i < text.Length; i++)
        {
            var ch = text[i];
            if (quoted)
            {
                if (ch == '"' && i + 1 < text.Length && text[i + 1] == '"') { field.Append('"'); i++; }
                else if (ch == '"') quoted = false;
                else field.Append(ch);
            }
            else if (ch == '"') quoted = true;
            else if (ch == ',') { record.Add(field.ToString()); field.Clear(); }
            else if (ch is '\n' or '\r')
            {
                if (ch == '\r' && i + 1 < text.Length && text[i + 1] == '\n') i++;
                record.Add(field.ToString()); field.Clear();
                records.Add(record); record = [];
            }
            else field.Append(ch);
        }
        if (field.Length > 0 || record.Count > 0) { record.Add(field.ToString()); records.Add(record); }
        return records;
    }

    // ================================================================ helpers
    private async Task<(List<(string Make, string Model, string Class)> Models, List<string> Locations)> ListsAsync(CancellationToken ct)
    {
        var models = await (from m in db.Models.AsNoTracking() join k in db.Makes on m.MakeId equals k.Id
                            orderby k.Name, m.Name select new { Make = k.Name, Model = m.Name, Class = m.ItemClass }).ToListAsync(ct);
        var locations = await db.Locations.AsNoTracking().Where(l => l.CanContainAssets).OrderBy(l => l.Name).Select(l => l.Name).ToListAsync(ct);
        return (models.Select(m => (m.Make, m.Model, m.Class)).ToList(), locations);
    }

    /// <summary>Header without the required mark; "Cabinet" is the name older files use for "Rack".</summary>
    private static string NormalizeHeader(string h)
    {
        var name = h.Trim().TrimEnd('*').Trim();
        return name.Equals("Cabinet", StringComparison.OrdinalIgnoreCase) ? "Rack" : name;
    }

    private static void WriteHeader(IXLWorksheet ws, IList<string> headers)
    {
        for (var i = 0; i < headers.Count; i++) ws.Cell(1, i + 1).Value = headers[i];
        var row = ws.Row(1);
        row.Style.Font.SetBold().Fill.SetBackgroundColor(XLColor.FromHtml("#E2E8F0"));
        ws.SheetView.FreezeRows(1);
        ws.Columns(1, headers.Count).Width = 16;
    }

    private static byte[] Save(XLWorkbook wb)
    {
        using var ms = new MemoryStream();
        wb.SaveAs(ms);
        return ms.ToArray();
    }

    private static string Text(object? v) => v switch
    {
        null => "",
        DateOnly d => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        IFormattable f => f.ToString(null, CultureInfo.InvariantCulture),
        _ => v.ToString() ?? "",
    };

    private static string Csv(string s) => s.IndexOfAny([',', '"', '\n', '\r']) >= 0 ? $"\"{s.Replace("\"", "\"\"")}\"" : s;
}
