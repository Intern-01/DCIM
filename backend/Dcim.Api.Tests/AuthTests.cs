using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Reflection;
using System.Text.Json.Nodes;
using Dcim.Api.Common.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Routing;

namespace Dcim.Api.Tests;

public class AuthorizationAttributeTests
{
    /// <summary>Viewer = GET only: every action that changes data needs the editor or admin policy (sign-in endpoints excepted).</summary>
    [Fact]
    public void Every_write_endpoint_needs_editor_or_admin()
    {
        var open = new List<string>();
        foreach (var controller in typeof(Program).Assembly.GetTypes().Where(t => typeof(ControllerBase).IsAssignableFrom(t) && !t.IsAbstract))
        {
            var classPolicy = controller.GetCustomAttributes<AuthorizeAttribute>().Select(a => a.Policy).FirstOrDefault(p => p is not null);
            foreach (var action in controller.GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly))
            {
                var verbs = action.GetCustomAttributes<HttpMethodAttribute>().SelectMany(a => a.HttpMethods).ToList();
                if (verbs.Count == 0 || verbs.All(v => v == "GET")) continue;
                if (controller.Name == "AuthController") continue;
                var policy = action.GetCustomAttributes<AuthorizeAttribute>().Select(a => a.Policy).FirstOrDefault(p => p is not null) ?? classPolicy;
                if (policy is not (Policies.Editor or Policies.Admin)) open.Add($"{controller.Name}.{action.Name} ({string.Join(",", verbs)}) → {policy ?? "none"}");
            }
        }
        Assert.Empty(open);
    }
}

[Collection(ApiCollection.Name)]
public class AuthTests(DcimApiFactory factory)
{
    private readonly TestApi admin = new(factory.CreateClient());
    private static CancellationToken Ct => TestApi.Ct;

    private async Task<HttpResponseMessage> LoginRaw(string username, string password) =>
        await factory.AnonymousClient().PostAsJsonAsync("/api/auth/login", new { username, password }, Ct);

    private static HttpClient WithToken(HttpClient client, string token)
    {
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return client;
    }

    private async Task<object> ItemBodyAsync(long room, string name) =>
        new { name = TestApi.U(name), itemClass = "ups", modelId = await admin.ModelAsync(await admin.MakeAsync(), "ups", "free_standing"), locationId = room, status = "installed" };

    private async Task<JsonNode> NewUserAsync(string role, string password = "Start-pass-2026", bool mustChange = false) =>
        await admin.Post("/api/users", new { username = TestApi.U(role).ToLowerInvariant(), fullName = $"Test {role}", role, isActive = true, password, mustChangePassword = mustChange });

    [Fact]
    public async Task Without_a_token_the_api_answers_401_except_health_ping_and_the_login_page()
    {
        var anon = factory.AnonymousClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.GetAsync("/api/items", Ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.GetAsync("/api/locations/tree", Ct)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await anon.GetAsync("/api/health", Ct)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await anon.GetAsync("/api/ping", Ct)).StatusCode);
        var page = await new TestApi(anon).Get("/api/auth/login-page");
        Assert.Equal("Authorised users only. All activity is logged.", page["banner"]!.GetValue<string>());
        Assert.Equal(10, page["passwordMinLength"]!.GetValue<int>());
        // links and images send the token in the query string (GET only)
        Assert.Equal(HttpStatusCode.OK, (await anon.GetAsync($"/api/items?access_token={factory.TokenFor("admin")}", Ct)).StatusCode);
        var tampered = factory.TokenFor("admin")[..^4] + "AAAA";
        Assert.Equal(HttpStatusCode.Unauthorized, (await WithToken(factory.AnonymousClient(), tampered).GetAsync("/api/items", Ct)).StatusCode);
    }

    [Fact]
    public async Task Seeded_admin_signs_in_with_the_first_password_and_must_change_it()
    {
        var ok = await admin.Ok(await LoginRaw("Admin", "ChangeMe!123"));    // user name is not case-sensitive
        Assert.Equal("admin", ok["user"]!["username"]!.GetValue<string>());
        Assert.Equal("admin", ok["user"]!["role"]!.GetValue<string>());
        Assert.True(ok["user"]!["mustChangePassword"]!.GetValue<bool>());
        Assert.Equal(30, ok["sessionMinutes"]!.GetValue<int>());
        var client = WithToken(factory.AnonymousClient(), ok["token"]!.GetValue<string>());
        var blocked = await admin.Problem(await client.GetAsync("/api/items", Ct), HttpStatusCode.Forbidden);
        Assert.Equal("Password change required", blocked["title"]!.GetValue<string>());
        Assert.Equal("admin", (await new TestApi(client).Get("/api/auth/me"))["username"]!.GetValue<string>());

        var audit = await admin.Get("/api/audit?action=login&user=admin");
        Assert.Contains(audit["items"]!.AsArray(), a => a!["action"]!.GetValue<string>() == "login" && a["newValue"] is null);
    }

    [Fact]
    public async Task First_sign_in_password_change_follows_the_policy_and_returns_a_working_token()
    {
        var user = await NewUserAsync("viewer", mustChange: true);
        var name = user["username"]!.GetValue<string>();
        var first = await admin.Ok(await LoginRaw(name, "Start-pass-2026"));
        var api = new TestApi(WithToken(factory.AnonymousClient(), first["token"]!.GetValue<string>()));

        var wrong = await api.Problem(await api.PostRaw("/api/auth/change-password", new { currentPassword = "nope", newPassword = "Better-pass-77" }), HttpStatusCode.BadRequest);
        Assert.NotNull(wrong["errors"]!["currentPassword"]);
        foreach (var (bad, message) in new[] { ("short1", "At least 10"), ("onlylettersxx", "digit"), ($"{name}-2026x", "user name"), ("Start-pass-2026", "differ") })
        {
            var p = await api.Problem(await api.PostRaw("/api/auth/change-password", new { currentPassword = "Start-pass-2026", newPassword = bad }), HttpStatusCode.BadRequest);
            Assert.Contains(message, p["errors"]!["newPassword"]![0]!.GetValue<string>());
        }
        var changed = await api.Post("/api/auth/change-password", new { currentPassword = "Start-pass-2026", newPassword = "Better-pass-77" });
        Assert.False(changed["user"]!["mustChangePassword"]!.GetValue<bool>());
        Assert.NotNull(changed["user"]!["passwordChangedAt"]);
        var after = new TestApi(WithToken(factory.AnonymousClient(), changed["token"]!.GetValue<string>()));
        await after.Get("/api/items");
        await admin.Problem(await LoginRaw(name, "Start-pass-2026"), HttpStatusCode.Unauthorized);
        await admin.Ok(await LoginRaw(name, "Better-pass-77"));
        var refreshed = await after.Post("/api/auth/refresh", new { });
        await new TestApi(WithToken(factory.AnonymousClient(), refreshed["token"]!.GetValue<string>())).Get("/api/items");

        // the hash is never in the audit log
        var audit = await admin.Get($"/api/audit?entityType=users&entityId={user["id"]}&pageSize=200");
        Assert.All(audit["items"]!.AsArray().Where(a => a!["field"]?.GetValue<string>() == "password_hash"),
            a => Assert.Equal("***", a!["newValue"]!.GetValue<string>()));
    }

    [Fact]
    public async Task Wrong_password_401_and_five_in_a_row_lock_the_account_until_an_admin_unlocks_it()
    {
        var user = await NewUserAsync("editor");
        var name = user["username"]!.GetValue<string>();
        var unknown = await admin.Problem(await LoginRaw("nobody-here", "whatever-1"), HttpStatusCode.Unauthorized);
        var wrong = await admin.Problem(await LoginRaw(name, "Wrong-pass-1"), HttpStatusCode.Unauthorized);
        Assert.Equal(unknown["detail"]!.GetValue<string>(), wrong["detail"]!.GetValue<string>());   // no hint which part was wrong
        for (var i = 0; i < 4; i++) await admin.Problem(await LoginRaw(name, "Wrong-pass-1"), HttpStatusCode.Unauthorized);
        var locked = await admin.Problem(await LoginRaw(name, "Start-pass-2026"), (HttpStatusCode)423);
        Assert.Contains("Too many wrong passwords", locked["detail"]!.GetValue<string>());
        Assert.NotNull((await admin.Get($"/api/users/{user["id"]}"))["lockedUntil"]);

        var unlocked = await admin.Post($"/api/users/{user["id"]}/unlock", new { });
        Assert.Null(unlocked["lockedUntil"]);
        await admin.Ok(await LoginRaw(name, "Start-pass-2026"));

        var audit = (await admin.Get($"/api/audit?action=login&entityType=users&entityId={user["id"]}&pageSize=50"))["items"]!.AsArray();
        Assert.Contains(audit, a => a!["newValue"]?.GetValue<string>() == "failed, locked");
        Assert.Contains(audit, a => a!["newValue"]?.GetValue<string>() == "locked");

        await admin.Put($"/api/users/{user["id"]}", new { fullName = "Off", role = "editor", isActive = false, mustChangePassword = false });
        Assert.Equal("This account is disabled.", (await admin.Problem(await LoginRaw(name, "Start-pass-2026"), HttpStatusCode.Unauthorized))["detail"]!.GetValue<string>());
    }

    [Fact]
    public async Task Viewer_cannot_edit_and_editor_cannot_open_users_or_settings()
    {
        var (_, room) = await admin.RoomAsync();
        var viewer = new TestApi(factory.ClientAs("viewer"));
        var editor = new TestApi(factory.ClientAs("editor"));
        var item = await ItemBodyAsync(room, "UPS");

        await viewer.Get("/api/items");
        await viewer.Get($"/api/locations/{room}");
        await viewer.Get("/api/alarms/active");
        Assert.Equal(HttpStatusCode.Forbidden, (await viewer.PostRaw("/api/items", item)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await viewer.PostRaw("/api/alarms/1/ack", new { })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await viewer.Http.GetAsync("/api/users", Ct)).StatusCode);

        var created = await editor.Post("/api/items", item);
        Assert.Equal("editor", (await admin.Get($"/api/audit?entityType=items&entityId={created["id"]}&action=create"))["items"]![0]!["username"]!.GetValue<string>()[..6]);
        Assert.Equal(HttpStatusCode.Forbidden, (await editor.Http.GetAsync("/api/users", Ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await editor.Http.GetAsync("/api/settings", Ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await editor.PostRaw("/api/alarm-rules/defaults", new { })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await editor.PostRaw("/api/locations", new { code = TestApi.U("X"), name = TestApi.U("X"), level = "site" })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await editor.PostRaw("/api/alarms/999999/ack", new { })).StatusCode);   // allowed, the alarm does not exist
    }

    [Fact]
    public async Task Location_scope_limits_tree_items_dashboard_and_scene()
    {
        var (siteA, roomA) = await admin.RoomAsync();
        var (siteB, roomB) = await admin.RoomAsync();
        var inA = await admin.Post("/api/items", await ItemBodyAsync(roomA, "UPS-A"));
        var inB = await admin.Post("/api/items", await ItemBodyAsync(roomB, "UPS-B"));
        var scoped = new TestApi(factory.ClientAs("viewer", siteA));

        var tree = (await scoped.Get("/api/locations/tree")).AsArray();
        Assert.Contains(tree, n => n!["id"]!.GetValue<long>() == siteA);
        Assert.DoesNotContain(tree, n => n!["id"]!.GetValue<long>() == siteB);
        var items = (await scoped.Get("/api/items?pageSize=200"))["items"]!.AsArray();
        Assert.Contains(items, i => i!["id"]!.GetValue<long>() == TestApi.Id(inA));
        Assert.DoesNotContain(items, i => i!["id"]!.GetValue<long>() == TestApi.Id(inB));
        Assert.Equal(HttpStatusCode.NotFound, (await scoped.Http.GetAsync($"/api/items/{inB["id"]}", Ct)).StatusCode);
        await scoped.Get($"/api/items/{inA["id"]}");
        Assert.Equal(HttpStatusCode.NotFound, (await scoped.Http.GetAsync($"/api/locations/{roomB}", Ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await scoped.Http.GetAsync($"/api/dashboard/overview?locationId={roomB}", Ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await scoped.Http.GetAsync($"/api/alarms/active?locationId={roomB}", Ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await scoped.Http.GetAsync($"/api/floorplans/{roomB}/scene", Ct)).StatusCode);
        await scoped.Get($"/api/dashboard/overview?locationId={roomA}");
        // the whole-site dashboard counts only the user's locations
        var all = await admin.Get("/api/dashboard/inventory");
        var mine = await scoped.Get("/api/dashboard/inventory");
        Assert.True(mine["items"]!.GetValue<int>() < all["items"]!.GetValue<int>(), $"{mine["items"]} vs {all["items"]}");
    }

    [Fact]
    public async Task Admin_manages_users_scopes_and_cannot_lock_themselves_out()
    {
        var bad = await admin.Problem(await admin.PostRaw("/api/users", new { username = "A B", role = "boss", email = "nope", isActive = true, password = "", mustChangePassword = true }), HttpStatusCode.BadRequest);
        Assert.NotNull(bad["errors"]!["username"]);
        Assert.NotNull(bad["errors"]!["role"]);
        Assert.NotNull(bad["errors"]!["email"]);
        Assert.NotNull(bad["errors"]!["password"]);
        var weak = await admin.Problem(await admin.PostRaw("/api/users", new { username = TestApi.U("weak").ToLowerInvariant(), role = "viewer", isActive = true, password = "abc", mustChangePassword = true }), HttpStatusCode.BadRequest);
        Assert.NotNull(weak["errors"]!["password"]);

        var user = await NewUserAsync("viewer", mustChange: true);
        var dup = await admin.Problem(await admin.PostRaw("/api/users", new { username = user["username"]!.GetValue<string>(), role = "viewer", isActive = true, password = "Start-pass-2026", mustChangePassword = true }), HttpStatusCode.BadRequest);
        Assert.Contains("taken", dup["errors"]!["username"]![0]!.GetValue<string>());

        var (site, room) = await admin.RoomAsync();
        var scoped = await admin.Put($"/api/users/{user["id"]}/scopes", new { locationIds = new[] { site, room } });
        Assert.Equal(2, scoped["scopes"]!.AsArray().Count);
        Assert.All(scoped["scopes"]!.AsArray(), s => Assert.False(string.IsNullOrEmpty(s!["path"]!.GetValue<string>())));
        await admin.Problem(await admin.PutRaw($"/api/users/{user["id"]}/scopes", new { locationIds = new[] { 99999999L } }), HttpStatusCode.BadRequest);
        var promoted = await admin.Put($"/api/users/{user["id"]}", new { fullName = "Promoted", email = "p@example.com", role = "editor", isActive = true, password = "Reset-pass-2026", mustChangePassword = true });
        Assert.Equal(("editor", "Promoted", true), (promoted["role"]!.GetValue<string>(), promoted["fullName"]!.GetValue<string>(), promoted["mustChangePassword"]!.GetValue<bool>()));
        Assert.Contains((await admin.Get("/api/users")).AsArray(), u => u!["id"]!.GetValue<long>() == TestApi.Id(user));

        var me = await admin.Get("/api/auth/me");
        await admin.Problem(await admin.PutRaw($"/api/users/{me["id"]}", new { role = "viewer", isActive = true, mustChangePassword = false }), HttpStatusCode.Conflict);
        await admin.Problem(await admin.Http.DeleteAsync($"/api/users/{me["id"]}", Ct), HttpStatusCode.Conflict);

        Assert.Equal(HttpStatusCode.NoContent, (await admin.Http.DeleteAsync($"/api/users/{user["id"]}", Ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.Http.GetAsync($"/api/users/{user["id"]}", Ct)).StatusCode);
    }
}
