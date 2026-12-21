using FluentValidation;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Dcim.Api.Common.Errors;

/// <summary>A business-rule failure that becomes an RFC 7807 ProblemDetails response.</summary>
public class ApiException(int status, string title, string? detail = null, IDictionary<string, string[]>? errors = null)
    : Exception(detail ?? title)
{
    public int Status { get; } = status;
    public string Title { get; } = title;
    public string? Detail { get; } = detail;
    public IDictionary<string, string[]>? Errors { get; } = errors;

    public static ApiException NotFound(string what, object id) => new(404, "Not found", $"{what} {id} does not exist.");
    public static ApiException Conflict(string detail) => new(409, "Conflict", detail);
    public static ApiException Invalid(string field, string message) =>
        new(400, "Validation failed", message, new Dictionary<string, string[]> { [field] = [message] });
    public static ApiException Invalid(IDictionary<string, string[]> errors) =>
        new(400, "Validation failed", string.Join(" ", errors.SelectMany(e => e.Value)), errors);
}

public static class ValidationExtensions
{
    /// <summary>Runs a FluentValidation validator and throws a 400 ApiException with per-field errors.</summary>
    public static async Task EnsureValidAsync<T>(this IValidator<T> validator, T instance, CancellationToken ct = default)
    {
        var result = await validator.ValidateAsync(instance, ct);
        if (result.IsValid) return;
        throw ApiException.Invalid(result.Errors
            .GroupBy(e => ToCamel(e.PropertyName))
            .ToDictionary(g => g.Key, g => g.Select(e => e.ErrorMessage).Distinct().ToArray()));
    }

    private static string ToCamel(string s) =>
        string.Join('.', s.Split('.').Select(p => p.Length == 0 ? p : char.ToLowerInvariant(p[0]) + p[1..]));
}

/// <summary>Turns ApiException and database constraint errors into ProblemDetails.</summary>
public sealed class ApiExceptionHandler(IProblemDetailsService problemDetails, ILogger<ApiExceptionHandler> log) : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(HttpContext http, Exception exception, CancellationToken ct)
    {
        ProblemDetails? problem = exception switch
        {
            ApiException { Errors: not null } e => new ValidationProblemDetails(e.Errors) { Status = e.Status, Title = e.Title, Detail = e.Detail },
            ApiException e => new ProblemDetails { Status = e.Status, Title = e.Title, Detail = e.Detail },
            DbUpdateException { InnerException: PostgresException pg } => FromPostgres(pg),
            BadHttpRequestException b => new ProblemDetails { Status = b.StatusCode, Title = "Bad request", Detail = b.Message },
            _ => null,
        };
        if (problem is null) return false;
        if (problem.Status >= 500) log.LogError(exception, "Unhandled database error");

        http.Response.StatusCode = problem.Status ?? 400;
        return await problemDetails.TryWriteAsync(new ProblemDetailsContext { HttpContext = http, ProblemDetails = problem, Exception = exception });
    }

    private static ProblemDetails FromPostgres(PostgresException pg) => pg.SqlState switch
    {
        PostgresErrorCodes.UniqueViolation => new ProblemDetails { Status = 409, Title = "Conflict", Detail = $"A record with the same value already exists ({pg.ConstraintName})." },
        PostgresErrorCodes.ForeignKeyViolation => new ProblemDetails { Status = 409, Title = "Conflict", Detail = $"The record is referenced by other data or points to a missing record ({pg.ConstraintName})." },
        PostgresErrorCodes.CheckViolation => new ProblemDetails { Status = 400, Title = "Validation failed", Detail = $"A value is not allowed ({pg.ConstraintName})." },
        _ => new ProblemDetails { Status = 500, Title = "Database error", Detail = pg.MessageText },
    };
}
