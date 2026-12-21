// DCIM API. Phase 0 skeleton: only proves the project builds and starts.
// Phase 1 adds controllers, ProblemDetails, CORS, OpenAPI + Scalar, database and health checks.
var builder = WebApplication.CreateBuilder(args);

var app = builder.Build();

app.MapGet("/api/ping", () => Results.Ok(new { status = "ok", service = "dcim-api" }));

app.Run();

// Lets the test project start the API in memory (WebApplicationFactory<Program>).
public partial class Program;
