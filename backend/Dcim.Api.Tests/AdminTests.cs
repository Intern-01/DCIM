using System.Net;
using Dcim.Api.Modules.Admin;
using Microsoft.Extensions.DependencyInjection;

namespace Dcim.Api.Tests;

[Collection(ApiCollection.Name)]
public class AdminTests(DcimApiFactory factory)
{
    private readonly TestApi api = new(factory.CreateClient());

    [Fact]
    public async Task Picklist_values_are_unique_per_list_and_keep_their_order()
    {
        var type = "t" + Guid.NewGuid().ToString("N")[..8];
        var a = await api.Post("/api/picklists", new { listType = type, value = "Alpha" });
        var b = await api.Post("/api/picklists", new { listType = type, value = " Beta " });
        Assert.Equal(1, a["sortOrder"]!.GetValue<int>());
        Assert.Equal(2, b["sortOrder"]!.GetValue<int>());
        Assert.Equal("Beta", b["value"]!.GetValue<string>());

        await api.Problem(await api.PostRaw("/api/picklists", new { listType = type, value = "alpha" }), HttpStatusCode.Conflict);
        await api.Problem(await api.PostRaw("/api/picklists", new { listType = "Bad Type", value = "x" }), HttpStatusCode.BadRequest);

        await api.Put($"/api/picklists/{TestApi.Id(b)}", new { listType = type, value = "Beta", sortOrder = 0 });
        var list = (await api.Get($"/api/picklists?listType={type}")).AsArray();
        Assert.Equal(["Beta", "Alpha"], list.Select(x => x!["value"]!.GetValue<string>()));

        Assert.Equal(HttpStatusCode.NoContent, (await api.Http.DeleteAsync($"/api/picklists/{TestApi.Id(a)}", TestApi.Ct)).StatusCode);
        Assert.Single((await api.Get($"/api/picklists?listType={type}")).AsArray());
    }

    [Fact]
    public async Task Custom_field_in_use_keeps_its_type_and_options_and_delete_removes_the_values()
    {
        var (_, room) = await api.RoomAsync();
        var make = await api.MakeAsync();
        var model = await api.ModelAsync(make, "passive", "rackable", 1);

        var p = await api.Problem(await api.PostRaw("/api/custom-fields", new { label = TestApi.U("Colour"), fieldType = "select" }), HttpStatusCode.BadRequest);
        Assert.NotNull(p["errors"]!["options"]);

        var field = await api.Post("/api/custom-fields", new
        {
            label = TestApi.U("Colour"), fieldType = "select", options = new[] { "Red", " Blue ", "Red" }, itemClasses = new[] { "passive" },
        });
        var id = TestApi.Id(field);
        Assert.Equal(["Red", "Blue"], field["options"]!.AsArray().Select(x => x!.GetValue<string>()));
        Assert.Equal(0, field["usedBy"]!.GetValue<int>());

        var item = await api.Post("/api/items", new
        {
            name = TestApi.U("PP"), itemClass = "passive", modelId = model, locationId = room,
            customFields = new Dictionary<string, object> { [id.ToString()] = "Red" },
        });
        var listed = (await api.Get("/api/custom-fields?class=passive")).AsArray().Single(x => TestApi.Id(x!) == id)!;
        Assert.Equal(1, listed["usedBy"]!.GetValue<int>());

        var label = field["label"]!.GetValue<string>();
        await api.Problem(await api.PutRaw($"/api/custom-fields/{id}", new { label, fieldType = "text", itemClasses = new[] { "passive" } }), HttpStatusCode.Conflict);
        var gone = await api.Problem(await api.PutRaw($"/api/custom-fields/{id}", new { label, fieldType = "select", options = new[] { "Blue" }, itemClasses = new[] { "passive" } }), HttpStatusCode.Conflict);
        Assert.Contains("Red", gone["detail"]!.GetValue<string>());
        var wider = await api.Put($"/api/custom-fields/{id}", new { label, fieldType = "select", options = new[] { "Red", "Blue", "Green" }, itemClasses = new[] { "passive" } });
        Assert.Equal(3, wider["options"]!.AsArray().Count);

        Assert.Equal(HttpStatusCode.NoContent, (await api.Http.DeleteAsync($"/api/custom-fields/{id}", TestApi.Ct)).StatusCode);
        var after = await api.Get($"/api/items/{TestApi.Id(item)}");
        Assert.Null(after["customFields"]![id.ToString()]);
    }

    [Fact]
    public async Task Required_fields_are_replaced_per_class_and_enforced_on_items()
    {
        var (_, room) = await api.RoomAsync();
        var make = await api.MakeAsync();
        var model = await api.ModelAsync(make, "passive", "rackable", 1);
        try
        {
            await api.Problem(await api.PutRaw("/api/required-fields/passive", new[] { "name_of_nothing" }), HttpStatusCode.BadRequest);
            var set = await api.Put("/api/required-fields/passive", new[] { "serial_no", "vendor" });
            Assert.Equal(["serial_no", "vendor"], set.AsArray().Select(x => x!.GetValue<string>()));
            set = await api.Put("/api/required-fields/passive", new[] { "serial_no" });
            Assert.Single(set.AsArray());

            var all = await api.Get("/api/required-fields");
            Assert.Contains(all["fields"]!.AsArray(), f => f!["name"]!.GetValue<string>() == "serial_no" && f["label"]!.GetValue<string>() == "Serial number");
            Assert.Single(all["byClass"]!["passive"]!.AsArray());

            var p = await api.Problem(await api.PostRaw("/api/items", new { name = TestApi.U("PP"), itemClass = "passive", modelId = model, locationId = room }), HttpStatusCode.BadRequest);
            Assert.Contains("Serial number is required", p["errors"]!["serialNo"]![0]!.GetValue<string>());
            await api.Post("/api/items", new { name = TestApi.U("PP"), itemClass = "passive", modelId = model, locationId = room, serialNo = TestApi.U("SN") });
        }
        finally
        {
            await api.Put("/api/required-fields/passive", Array.Empty<string>());
        }
        await api.Problem(await api.Http.GetAsync("/api/required-fields/spaceship", TestApi.Ct), HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task Settings_are_checked_and_secrets_are_never_returned_or_logged()
    {
        var list = (await api.Get("/api/settings")).AsArray();
        Assert.Equal(SettingCatalog.All.Count, list.Count);
        Assert.Equal("90", Value(list, "retention_raw_days"));
        Assert.All(SettingCatalog.All.Where(d => d.IsSecret), d => Assert.True(SettingCatalog.LooksSecret(d.Key)));

        var p = await api.Problem(await api.PutRaw("/api/settings", new Dictionary<string, string?>
        {
            ["retention_raw_days"] = "0", ["threshold_power_pct_warn"] = "97", ["smtp_from"] = "not an address", ["made_up"] = "1", ["email_enabled"] = "true",
        }), HttpStatusCode.BadRequest);
        foreach (var key in new[] { "retention_raw_days", "threshold_power_pct_warn", "smtp_from", "made_up", "smtp_host" })
            Assert.NotNull(p["errors"]![key]);

        try
        {
            list = (await api.Put("/api/settings", new Dictionary<string, string?>
            {
                ["retention_raw_days"] = "30", ["smtp_host"] = "mail.example.test", ["smtp_from"] = "dcim@example.test",
                ["smtp_password"] = "hunter2-secret", ["email_enabled"] = "true",
            })).AsArray();
            Assert.Equal("30", Value(list, "retention_raw_days"));
            var secret = list.Single(x => x!["key"]!.GetValue<string>() == "smtp_password")!;
            Assert.Null(secret["value"]);
            Assert.True(secret["isSet"]!.GetValue<bool>());

            // null keeps the secret, the stored text is not the password, and the service can read it back
            list = (await api.Put("/api/settings", new Dictionary<string, string?> { ["smtp_password"] = null, ["smtp_port"] = "2525" })).AsArray();
            Assert.True(list.Single(x => x!["key"]!.GetValue<string>() == "smtp_password")!["isSet"]!.GetValue<bool>());
            var (scope, db) = factory.NewDb();
            using (scope)
            {
                var stored = db.Settings.Single(s => s.Key == "smtp_password").Value;
                Assert.DoesNotContain("hunter2", stored);
                var service = scope.ServiceProvider.GetRequiredService<SettingsService>();
                Assert.Equal("hunter2-secret", await service.GetAsync("smtp_password", TestApi.Ct));
                Assert.Equal("2525", await service.GetAsync("smtp_port", TestApi.Ct));
            }

            var audit = await api.Get("/api/audit?entityType=settings&entityId=smtp_password");
            Assert.True(audit["total"]!.GetValue<int>() >= 1);
            Assert.All(audit["items"]!.AsArray().Where(a => a!["field"]?.GetValue<string>() == "value"),
                a => Assert.Equal("***", a!["newValue"]!.GetValue<string>()));
        }
        finally
        {
            list = (await api.Put("/api/settings", new Dictionary<string, string?>
            {
                ["email_enabled"] = "", ["retention_raw_days"] = "90", ["smtp_host"] = "", ["smtp_from"] = "", ["smtp_password"] = "", ["smtp_port"] = "",
            })).AsArray();
        }
        Assert.False(list.Single(x => x!["key"]!.GetValue<string>() == "smtp_password")!["isSet"]!.GetValue<bool>());
        Assert.Equal("587", Value(list, "smtp_port"));
    }

    [Fact]
    public async Task Display_settings_return_the_colour_limits()
    {
        var d = await api.Get("/api/settings/display");
        Assert.Equal(25, d["inletTempC"]!["warn"]!.GetValue<double>());
        Assert.Equal(95, d["powerPct"]!["crit"]!.GetValue<double>());
        Assert.Equal(70, d["uUsedPct"]!["warn"]!.GetValue<double>());
    }

    [Fact]
    public async Task Audit_log_filters_by_table_record_action_and_text()
    {
        var name = TestApi.U("AuditMake");
        var make = TestApi.Id(await api.Post("/api/makes", new { name }));

        var page = await api.Get($"/api/audit?entityType=makes&entityId={make}&action=create");
        Assert.Equal(1, page["total"]!.GetValue<int>());
        var row = page["items"]![0]!;
        Assert.Equal("name", row["field"]!.GetValue<string>());
        Assert.Equal(name, row["newValue"]!.GetValue<string>());
        Assert.Equal("system", row["username"]!.GetValue<string>());

        Assert.Equal(1, (await api.Get($"/api/audit?search={name[^6..]}&pageSize=5"))["total"]!.GetValue<int>());
        Assert.Equal(0, (await api.Get($"/api/audit?entityType=makes&entityId={make}&to=2000-01-01T00:00:00Z"))["total"]!.GetValue<int>());
        Assert.Equal(1, (await api.Get($"/api/audit?entityType=makes&entityId={make}&from=2000-01-01T00:00:00Z"))["total"]!.GetValue<int>());

        var facets = await api.Get("/api/audit/facets");
        Assert.Contains(facets["entityTypes"]!.AsArray(), t => t!.GetValue<string>() == "makes");
        Assert.Contains(facets["users"]!.AsArray(), u => u!.GetValue<string>() == "system");
    }

    [Fact]
    public async Task Model_image_can_be_removed()
    {
        var make = await api.MakeAsync();
        var model = await api.ServerModelAsync(make);
        byte[] png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0];
        var form = new MultipartFormDataContent();
        var part = new ByteArrayContent(png);
        part.Headers.ContentType = new System.Net.Http.Headers.MediaTypeHeaderValue("image/png");
        form.Add(part, "file", "front.png");
        Assert.True((await api.Ok(await api.Http.PostAsync($"/api/models/{model}/image?face=front", form, TestApi.Ct)))["hasFrontImage"]!.GetValue<bool>());

        var after = await api.Ok(await api.Http.DeleteAsync($"/api/models/{model}/image?face=front", TestApi.Ct));
        Assert.False(after["hasFrontImage"]!.GetValue<bool>());
        await api.Problem(await api.Http.GetAsync($"/api/models/{model}/image?face=front", TestApi.Ct), HttpStatusCode.NotFound);
    }

    private static string? Value(System.Text.Json.Nodes.JsonArray list, string key) =>
        list.Single(x => x!["key"]!.GetValue<string>() == key)!["value"]?.GetValue<string>();
}
