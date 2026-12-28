using Dcim.Api.Common.Audit;
using Dcim.Api.Common.Errors;
using Dcim.Api.Common.Files;
using Dcim.Api.Common.Health;
using Dcim.Api.Common.Security;
using Dcim.Api.Database;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Diagnostics.HealthChecks;
using Microsoft.AspNetCore.HttpLogging;
using Microsoft.EntityFrameworkCore;
using FluentValidation;
using Scalar.AspNetCore;

var builder = WebApplication.CreateBuilder(args);
var services = builder.Services;
var config = builder.Configuration;

// ---- API basics ----
services.AddControllers();
services.AddProblemDetails();
services.AddExceptionHandler<ApiExceptionHandler>();
services.AddValidatorsFromAssemblyContaining<Program>();
services.AddOpenApi();
services.AddHttpContextAccessor();
services.AddSingleton(TimeProvider.System);
services.AddHttpLogging(o =>
{
    o.LoggingFields = HttpLoggingFields.RequestMethod | HttpLoggingFields.RequestPath |
                      HttpLoggingFields.ResponseStatusCode | HttpLoggingFields.Duration;
    o.CombineLogs = true;
});

// The web app (Vite dev server) runs on another port.
const string WebCors = "web";
services.AddCors(o => o.AddPolicy(WebCors, p => p
    .WithOrigins(config.GetSection("Cors:Origins").Get<string[]>() ?? ["http://localhost:5190", "http://127.0.0.1:5190"])
    .AllowAnyHeader().AllowAnyMethod()));

// Encrypts stored device secrets (SNMP community, v3 secrets, SMTP password).
var storageRoot = Path.Combine(builder.Environment.ContentRootPath, config["Storage:Root"] ?? "storage");
services.AddDataProtection()
    .SetApplicationName("DCIM")
    .PersistKeysToFileSystem(new DirectoryInfo(Path.Combine(storageRoot, "keys")));

// ---- Security (phase 15): JWT bearer, role policies, location scope ----
var signingKey = TokenService.LoadKey(config, storageRoot);
services.AddSingleton(signingKey);
services.AddSingleton<TokenService>();
services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(o =>
{
    o.MapInboundClaims = false;
    o.TokenValidationParameters = TokenService.Validation(signingKey);
    // Links and images (downloads, model pictures, floor plan backgrounds) cannot send a header: ?access_token=.
    o.Events = new JwtBearerEvents
    {
        OnMessageReceived = c =>
        {
            if (string.IsNullOrEmpty(c.Token) && c.Request.Method == HttpMethods.Get && c.Request.Query.TryGetValue("access_token", out var t))
                c.Token = t;
            return Task.CompletedTask;
        },
    };
});
services.AddDcimPolicies();
services.AddScoped<ICurrentUser, HttpCurrentUser>();
services.AddScoped<LocationScope>();
services.AddScoped<Dcim.Api.Modules.Auth.AuthService>();
services.AddHostedService<Dcim.Api.Modules.Auth.AuthSeeder>();

// ---- Database ----
services.AddScoped<AuditInterceptor>();
services.AddDbContext<DcimDbContext>((sp, o) => o
    .UseNpgsql(config.GetConnectionString("Dcim")
               ?? throw new InvalidOperationException("ConnectionStrings:Dcim is not set"))
    .AddInterceptors(sp.GetRequiredService<AuditInterceptor>()));

// ---- Modules ----
services.AddScoped<Dcim.Api.Modules.Admin.AdminService>();
services.AddScoped<Dcim.Api.Modules.Admin.SettingsService>();
services.AddScoped<Dcim.Api.Modules.Locations.LocationService>();
services.AddScoped<Dcim.Api.Modules.Models.ModelService>();
services.AddSingleton<Dcim.Api.Modules.Models.ModelCatalogue>();
services.AddScoped<Dcim.Api.Modules.Models.CatalogueService>();
services.AddScoped<Dcim.Api.Modules.Racks.RackRules>();
services.AddScoped<Dcim.Api.Modules.Racks.RackService>();
services.AddScoped<Dcim.Api.Modules.Power.PowerService>();
services.AddScoped<Dcim.Api.Modules.Power.RackFeedService>();
services.AddScoped<Dcim.Api.Modules.Dashboard.DashboardService>();
services.AddScoped<Dcim.Api.Modules.Alarms.AlarmService>();
services.AddScoped<Dcim.Api.Modules.Alarms.NotificationSender>();
services.AddSingleton<Dcim.Api.Modules.Alarms.AlarmEngine>();
services.AddSingleton<Dcim.Api.Modules.Alarms.AlarmNotifier>();
services.AddHostedService(sp => sp.GetRequiredService<Dcim.Api.Modules.Alarms.AlarmNotifier>());
services.AddHttpClient();
services.AddScoped<Dcim.Api.Modules.Assets.CustomFieldRules>();
services.AddScoped<Dcim.Api.Modules.Assets.ItemService>();
services.AddScoped<Dcim.Api.Modules.Assets.AttachmentService>();
services.AddScoped<Dcim.Api.Modules.Assets.ImportExportService>();
services.AddScoped<Dcim.Api.Modules.FloorPlans.FloorPlanRules>();
services.AddScoped<Dcim.Api.Modules.FloorPlans.FloorPlanService>();
services.AddScoped<Dcim.Api.Modules.FloorPlans.SceneService>();
services.AddScoped<Dcim.Api.Modules.FloorPlans.FloorAreaService>();

// ---- Collection + telemetry (phase 4) ----
services.Configure<Dcim.Api.Modules.Collection.CollectionOptions>(config.GetSection("Collection"));
services.AddSingleton<Dcim.Api.Modules.Collection.DeviceSecrets>();
services.AddSingleton<Dcim.Api.Modules.Collection.Drivers.IProtocolDriver, Dcim.Api.Modules.Collection.Drivers.SnmpDriver>();
services.AddSingleton<Dcim.Api.Modules.Collection.Drivers.IProtocolDriver, Dcim.Api.Modules.Collection.Drivers.ModbusDriver>();
services.AddSingleton<Dcim.Api.Modules.Collection.Drivers.IProtocolDriver, Dcim.Api.Modules.Collection.Drivers.BacnetDriver>();
services.AddSingleton<Dcim.Api.Modules.Collection.DeviceReader>();
services.AddSingleton<Dcim.Api.Modules.Telemetry.LatestValueCache>();
services.AddSingleton<Dcim.Api.Modules.Telemetry.TelemetryWriter>();
services.AddHostedService(sp => sp.GetRequiredService<Dcim.Api.Modules.Telemetry.TelemetryWriter>());
services.AddSingleton<Dcim.Api.Modules.Collection.PollingService>();
services.AddHostedService(sp => sp.GetRequiredService<Dcim.Api.Modules.Collection.PollingService>());
services.AddScoped<Dcim.Api.Modules.Collection.DeviceService>();
services.AddScoped<Dcim.Api.Modules.Telemetry.DerivedValues>();
services.AddSingleton<Dcim.Api.Modules.Telemetry.QuestDbReader>();
services.AddScoped<Dcim.Api.Modules.Telemetry.TelemetryService>();
services.AddSingleton<Dcim.Api.Modules.Telemetry.RetentionService>();
services.AddHostedService(sp => sp.GetRequiredService<Dcim.Api.Modules.Telemetry.RetentionService>());

// ---- Files ----
services.AddSingleton<IFileStorage, DiskFileStorage>();

// ---- Health ----
services.AddHealthChecks()
    .AddCheck<PostgresHealthCheck>("postgres", tags: ["db"])
    .AddCheck<QuestDbHealthCheck>("questdb", tags: ["db"]);

var app = builder.Build();

app.UseHttpLogging();
app.UseExceptionHandler();
app.UseStatusCodePages();
app.UseCors(WebCors);
app.UseAuthentication();
app.UseMustChangePassword();
app.UseAuthorization();

app.MapOpenApi().AllowAnonymous();      // /openapi/v1.json
app.MapScalarApiReference(o => o.WithTitle("DCIM API")).AllowAnonymous();   // /scalar
app.MapHealthChecks("/api/health", new HealthCheckOptions { ResponseWriter = HealthResponse.WriteAsync }).AllowAnonymous();
app.MapGet("/api/ping", () => Results.Ok(new { status = "ok", service = "dcim-api" })).WithTags("System").AllowAnonymous();
app.MapControllers();

app.Run();

// Lets the test project start the API in memory (WebApplicationFactory<Program>).
public partial class Program;
