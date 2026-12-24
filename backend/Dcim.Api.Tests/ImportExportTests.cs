using System.Net;
using System.Text;
using ClosedXML.Excel;

namespace Dcim.Api.Tests;

[Collection(ApiCollection.Name)]
public class ImportExportTests(DcimApiFactory factory)
{
    private readonly TestApi api = new(factory.CreateClient());

    private async Task<(long Room, string RoomName, string Make, string CabModel, string SrvModel)> SetupAsync()
    {
        var (_, room) = await api.RoomAsync();
        var roomName = (await api.Get($"/api/locations/{room}"))["name"]!.GetValue<string>();
        var makeName = TestApi.U("Mk");
        var make = TestApi.Id(await api.Post("/api/makes", new { name = makeName }));
        var cab = await api.Get($"/api/models/{await api.CabinetModelAsync(make)}");
        var srv = await api.Get($"/api/models/{await api.ServerModelAsync(make, 2)}");
        return (room, roomName, makeName, cab["name"]!.GetValue<string>(), srv["name"]!.GetValue<string>());
    }

    [Fact]
    public async Task Template_has_one_sheet_per_class_group()
    {
        var bytes = await api.Http.GetByteArrayAsync("/api/items/import-template", TestApi.Ct);
        using var wb = new XLWorkbook(new MemoryStream(bytes));
        var names = wb.Worksheets.Select(w => w.Name).ToList();
        Assert.Equal(["Read me", "Racks", "IT equipment", "Power", "Cooling and sensors", "Lists"], names);
        Assert.Equal("Name*", wb.Worksheet("Racks").Cell(1, 1).GetString());
    }

    [Fact]
    public async Task Dry_run_reports_row_errors_and_saves_nothing()
    {
        var (room, roomName, make, cabModel, srvModel) = await SetupAsync();
        var file = Workbook(
            ("Cabinets", [["R1", "cabinet", make, cabModel, roomName, "", "", "", "installed"]]),
            ("IT equipment",
            [
                ["S1", "server", make, srvModel, roomName, "R1", "10", "front", "installed"],
                ["S2", "server", make, srvModel, roomName, "R1", "11", "front", "installed"],    // overlaps S1
                ["S3", "server", make, "No such model", roomName, "R1", "20", "front", "planned"],
                ["", "server", make, srvModel, roomName, "R1", "30", "front", "planned"],         // no name
                ["S5", "server", make, srvModel, roomName, "R1", "42", "front", "planned"],       // does not fit
            ]));

        var result = await Import(file, "items.xlsx", dryRun: true);
        Assert.True(result["dryRun"]!.GetValue<bool>());
        Assert.False(result["committed"]!.GetValue<bool>());
        Assert.Equal(6, result["rows"]!.GetValue<int>());
        Assert.Equal(2, result["valid"]!.GetValue<int>());
        var errors = result["errors"]!.AsArray();
        Assert.Contains(errors, e => e!["row"]!.GetValue<int>() == 3 && e["sheet"]!.GetValue<string>() == "IT equipment" && e["message"]!.GetValue<string>().Contains("overlaps"));
        Assert.Contains(errors, e => e!["row"]!.GetValue<int>() == 4 && e["field"]!.GetValue<string>() == "Model");
        Assert.Contains(errors, e => e!["row"]!.GetValue<int>() == 5 && e["field"]!.GetValue<string>() == "name");
        Assert.Contains(errors, e => e!["row"]!.GetValue<int>() == 6 && e["message"]!.GetValue<string>().Contains("U43"));

        Assert.Equal(0, (await api.Get($"/api/items?locationId={room}"))["total"]!.GetValue<int>());
    }

    [Fact]
    public async Task Real_import_is_all_or_nothing()
    {
        var (room, roomName, make, cabModel, srvModel) = await SetupAsync();
        var bad = Workbook(("Cabinets", [["R1", "cabinet", make, cabModel, roomName]]), ("IT equipment", [["S1", "server", make, srvModel, "Nowhere", "R1", "1"]]));
        var r1 = await Import(bad, "bad.xlsx", dryRun: false);
        Assert.False(r1["committed"]!.GetValue<bool>());
        Assert.Equal(0, (await api.Get($"/api/items?locationId={room}"))["total"]!.GetValue<int>());

        var good = Workbook(("Cabinets", [["R1", "", make, cabModel, roomName]]), ("IT equipment", [["S1", "server", make, srvModel, roomName, "R1", "1", "front", "installed"]]));
        var r2 = await Import(good, "good.xlsx", dryRun: false);
        Assert.True(r2["committed"]!.GetValue<bool>(), r2.ToJsonString());
        var list = await api.Get($"/api/items?locationId={room}&class=server");
        Assert.Equal("R1", list["items"]![0]!["cabinetName"]!.GetValue<string>());
    }

    /// <summary>The other tests use the older names "Cabinets", "Cabinet" and "cabinet", which are still read.</summary>
    [Fact]
    public async Task Files_name_a_cabinet_rack()
    {
        var (room, roomName, make, cabModel, srvModel) = await SetupAsync();
        const string head = "Name*,Class*,Make*,Model*,Location*,Rack,U position,Face\n";
        var missing = await Import(Encoding.UTF8.GetBytes($"{head}S1,server,{make},{srvModel},{roomName},R9,1,front\n"), "items.csv", dryRun: true);
        Assert.Equal(("Rack", $"Rack 'R9' was not found in {roomName}."), (missing["errors"]![0]!["field"]!.GetValue<string>(), missing["errors"]![0]!["message"]!.GetValue<string>()));

        var r = await Import(Encoding.UTF8.GetBytes($"{head}R1,rack,{make},{cabModel},{roomName},,,\nS1,server,{make},{srvModel},{roomName},R1,1,front\n"), "items.csv", dryRun: false);
        Assert.True(r["committed"]!.GetValue<bool>(), r.ToJsonString());
        Assert.Equal(1, (await api.Get($"/api/items?locationId={room}&class=cabinet"))["total"]!.GetValue<int>());
        Assert.Equal("R1", (await api.Get($"/api/items?locationId={room}&class=server"))["items"]![0]!["cabinetName"]!.GetValue<string>());
    }

    [Fact]
    public async Task Own_sizes_are_read_for_floor_equipment_only()
    {
        var (room, roomName, make, cabModel, srvModel) = await SetupAsync();
        const string head = "Name*,Class*,Make*,Model*,Location*,Width mm,Depth mm\n";
        var refused = await Import(Encoding.UTF8.GetBytes($"{head}S1,server,{make},{srvModel},{roomName},,790\n"), "items.csv", dryRun: true);
        Assert.Equal("Only floor equipment can have its own size. For other items set it on the model.", refused["errors"]![0]!["message"]!.GetValue<string>());

        var r = await Import(Encoding.UTF8.GetBytes($"{head}R1,rack,{make},{cabModel},{roomName},800,\n"), "items.csv", dryRun: false);
        Assert.True(r["committed"]!.GetValue<bool>(), r.ToJsonString());
        var id = TestApi.Id((await api.Get($"/api/items?locationId={room}&class=cabinet"))["items"]![0]!);
        Assert.Equal(800, (await api.Get($"/api/items/{id}"))["size"]!["widthMm"]!.GetValue<double>());
    }

    [Fact]
    public async Task Csv_import_and_export_round_trip()
    {
        var (room, roomName, make, cabModel, _) = await SetupAsync();
        var csv = $"Name*,Class*,Make*,Model*,Location*,Customer\n\"R, quoted\",cabinet,{make},{cabModel},{roomName},\"Big \"\"Co\"\"\"\n";
        var r = await Import(Encoding.UTF8.GetBytes(csv), "items.csv", dryRun: false);
        Assert.True(r["committed"]!.GetValue<bool>(), r.ToJsonString());

        var exported = await api.Http.GetStringAsync($"/api/items/export?format=csv&locationId={room}", TestApi.Ct);
        Assert.Contains("\"R, quoted\"", exported);
        Assert.Contains("\"Big \"\"Co\"\"\"", exported);

        var xlsx = await api.Http.GetByteArrayAsync($"/api/items/export?format=xlsx&locationId={room}", TestApi.Ct);
        using var wb = new XLWorkbook(new MemoryStream(xlsx));
        Assert.Equal("R, quoted", wb.Worksheet("Items").Cell(2, 2).GetString());
        Assert.Equal("rack", wb.Worksheet("Items").Cell(2, 3).GetString());
        Assert.Equal("Rack", wb.Worksheet("Items").Cell(1, 7).GetString());
    }

    [Fact]
    public async Task Import_refuses_the_same_asset_tag_twice()
    {
        var (_, roomName, make, cabModel, _) = await SetupAsync();
        var tag = TestApi.U("T");
        var csv = $"Name*,Class*,Make*,Model*,Location*,Asset tag\nT-1,cabinet,{make},{cabModel},{roomName},{tag}\nT-2,cabinet,{make},{cabModel},{roomName},{tag}\n";
        var r = await Import(Encoding.UTF8.GetBytes(csv), "items.csv", dryRun: true);
        var error = Assert.Single(r["errors"]!.AsArray())!;
        Assert.Equal("Asset tag", error["field"]!.GetValue<string>());
        Assert.Contains("already used by T-1", error["message"]!.GetValue<string>());
    }

    [Fact]
    public async Task Asset_report_downloads_match_the_items_export()
    {
        var (room, roomName, make, cabModel, _) = await SetupAsync();
        var csv = $"Name*,Class*,Make*,Model*,Location*\nRPT-1,cabinet,{make},{cabModel},{roomName}\n";
        Assert.True((await Import(Encoding.UTF8.GetBytes(csv), "items.csv", dryRun: false))["committed"]!.GetValue<bool>());

        var report = await api.Http.GetAsync($"/api/reports/assets.csv?locationId={room}&class=cabinet", TestApi.Ct);
        Assert.Equal(HttpStatusCode.OK, report.StatusCode);
        Assert.StartsWith("text/csv", report.Content.Headers.ContentType!.MediaType);
        Assert.EndsWith(".csv", report.Content.Headers.ContentDisposition!.FileNameStar ?? report.Content.Headers.ContentDisposition.FileName!.Trim('"'));
        var text = await report.Content.ReadAsStringAsync(TestApi.Ct);
        Assert.Equal(await api.Http.GetStringAsync($"/api/items/export?format=csv&locationId={room}&class=cabinet", TestApi.Ct), text);
        Assert.Contains("RPT-1", text);

        var xlsx = await api.Http.GetByteArrayAsync($"/api/reports/assets.xlsx?locationId={room}&search=RPT", TestApi.Ct);
        using var wb = new XLWorkbook(new MemoryStream(xlsx));
        Assert.Equal("RPT-1", wb.Worksheet("Items").Cell(2, 2).GetString());
    }

    private async Task<System.Text.Json.Nodes.JsonNode> Import(byte[] bytes, string name, bool dryRun)
    {
        var form = new MultipartFormDataContent { { new ByteArrayContent(bytes), "file", name } };
        return await api.Ok(await api.Http.PostAsync($"/api/items/import?dryRun={dryRun.ToString().ToLowerInvariant()}", form, TestApi.Ct));
    }

    private static readonly string[] Headers = ["Name*", "Class*", "Make*", "Model*", "Location*", "Cabinet", "U position", "Face", "Status"];

    private static byte[] Workbook(params (string Sheet, string[][] Rows)[] sheets)
    {
        using var wb = new XLWorkbook();
        foreach (var (sheet, rows) in sheets)
        {
            var ws = wb.AddWorksheet(sheet);
            for (var c = 0; c < Headers.Length; c++) ws.Cell(1, c + 1).Value = Headers[c];
            for (var r = 0; r < rows.Length; r++)
                for (var c = 0; c < rows[r].Length; c++) ws.Cell(r + 2, c + 1).Value = rows[r][c];
        }
        using var ms = new MemoryStream();
        wb.SaveAs(ms);
        return ms.ToArray();
    }
}
