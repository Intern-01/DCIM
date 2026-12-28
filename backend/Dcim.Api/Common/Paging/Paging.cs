using System.Linq.Expressions;
using System.Reflection;
using Microsoft.EntityFrameworkCore;

namespace Dcim.Api.Common.Paging;

/// <summary>Query-string paging: ?page=1&amp;pageSize=50&amp;sort=name or sort=-updatedAt (descending).</summary>
public record PageRequest(int Page = 1, int PageSize = 50, string? Sort = null)
{
    public const int MaxPageSize = 500;
    public int SafePage => Page < 1 ? 1 : Page;
    public int SafePageSize => PageSize < 1 ? 50 : Math.Min(PageSize, MaxPageSize);
}

/// <summary>Every list endpoint returns this shape.</summary>
public record PagedResult<T>(IReadOnlyList<T> Items, int Total, int Page, int PageSize);

public static class PagingExtensions
{
    /// <summary>
    /// Sorts by a property named in <paramref name="request"/>.Sort (camelCase or PascalCase, '-' prefix = descending;
    /// unknown names fall back to <paramref name="defaultSort"/>), then pages.
    /// </summary>
    public static async Task<PagedResult<T>> ToPagedAsync<T>(
        this IQueryable<T> query, PageRequest request, string defaultSort = "Id", CancellationToken ct = default)
    {
        var total = await query.CountAsync(ct);
        var sorted = ApplySort(query, request.Sort, defaultSort);
        var page = request.SafePage;
        var size = request.SafePageSize;
        var items = await sorted.Skip((page - 1) * size).Take(size).ToListAsync(ct);
        return new PagedResult<T>(items, total, page, size);
    }

    public static IQueryable<T> ApplySort<T>(IQueryable<T> query, string? sort, string defaultSort = "Id")
    {
        var desc = sort?.StartsWith('-') == true;
        var name = sort?.TrimStart('-', '+');
        var prop = Find<T>(name) ?? Find<T>(defaultSort.TrimStart('-'));
        if (prop is null) return query;
        if (string.IsNullOrWhiteSpace(name) || Find<T>(name) is null) desc = defaultSort.StartsWith('-');

        var param = Expression.Parameter(typeof(T), "x");
        var body = Expression.Property(param, prop);
        var lambda = Expression.Lambda(body, param);
        var method = desc ? nameof(Queryable.OrderByDescending) : nameof(Queryable.OrderBy);
        var call = Expression.Call(typeof(Queryable), method, [typeof(T), prop.PropertyType], query.Expression, Expression.Quote(lambda));
        // rows with the same value keep one order, so none is on two pages or on none
        if (prop.Name != "Id" && Find<T>("Id") is { } id)
            call = Expression.Call(typeof(Queryable), nameof(Queryable.ThenBy), [typeof(T), id.PropertyType], call, Expression.Quote(Expression.Lambda(Expression.Property(param, id), param)));
        return query.Provider.CreateQuery<T>(call);
    }

    private static PropertyInfo? Find<T>(string? name) =>
        string.IsNullOrWhiteSpace(name) ? null
        : typeof(T).GetProperty(name, BindingFlags.Public | BindingFlags.Instance | BindingFlags.IgnoreCase);
}
