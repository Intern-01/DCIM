using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using Dcim.Api.Common.Errors;
using Dcim.Api.Database;
using Dcim.Api.Database.Entities;
using Microsoft.EntityFrameworkCore;

namespace Dcim.Api.Modules.Assets;

/// <summary>Checks custom field values against their definitions and returns the JSON to store.</summary>
public sealed class CustomFieldRules(DcimDbContext db)
{
    public async Task<List<CustomFieldDef>> DefsForClassAsync(string itemClass, CancellationToken ct) =>
        (await db.CustomFieldDefs.AsNoTracking().OrderBy(d => d.DisplayOrder).ThenBy(d => d.Id).ToListAsync(ct))
        .Where(d => d.ItemClasses.Length == 0 || d.ItemClasses.Contains(itemClass)).ToList();

    public async Task<string> ValidateAsync(string itemClass, Dictionary<string, JsonElement>? values, long? itemId, CancellationToken ct)
    {
        values ??= [];
        var defs = await DefsForClassAsync(itemClass, ct);
        var byId = defs.ToDictionary(d => d.Id.ToString(CultureInfo.InvariantCulture));
        var errors = new Dictionary<string, string[]>();
        var result = new JsonObject();

        foreach (var key in values.Keys.Where(k => !byId.ContainsKey(k)))
            errors[$"customFields.{key}"] = [$"Custom field {key} does not exist for class {itemClass}."];

        foreach (var def in defs)
        {
            var key = def.Id.ToString(CultureInfo.InvariantCulture);
            var field = $"customFields.{key}";
            var has = values.TryGetValue(key, out var v) && !IsEmpty(v);
            if (!has)
            {
                if (def.IsRequired) errors[field] = [$"{def.Label} is required."];
                continue;
            }
            var (node, error) = Convert(def, v);
            if (error is not null) { errors[field] = [$"{def.Label}: {error}"]; continue; }
            result[key] = node;

            if (def.IsUnique && node is not null)
            {
                var text = node is JsonValue jv && jv.TryGetValue<string>(out var s) ? s : node.ToJsonString();
                var taken = await db.Database
                    .SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM items WHERE custom_fields ->> {key} = {text} AND id <> {itemId ?? 0}")
                    .SingleAsync(ct);
                if (taken > 0) errors[field] = [$"{def.Label} '{text}' is already used by another item."];
            }
        }
        if (errors.Count > 0) throw ApiException.Invalid(errors);
        return result.ToJsonString();
    }

    /// <summary>Options as stored: trimmed, no blanks, no repeats.</summary>
    public static string[] Clean(IEnumerable<string>? options) =>
        (options ?? []).Select(o => o?.Trim() ?? "").Where(o => o.Length > 0).Distinct().ToArray();

    private static bool IsEmpty(JsonElement v) =>
        v.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined
        || (v.ValueKind == JsonValueKind.String && string.IsNullOrWhiteSpace(v.GetString()))
        || (v.ValueKind == JsonValueKind.Array && v.GetArrayLength() == 0);

    private static (JsonNode? Node, string? Error) Convert(CustomFieldDef def, JsonElement v)
    {
        var options = def.Options is null ? [] : JsonSerializer.Deserialize<string[]>(def.Options) ?? [];
        switch (def.FieldType)
        {
            case "text":
            case "textarea":
                return v.ValueKind == JsonValueKind.String ? (JsonValue.Create(v.GetString()!.Trim()), null) : (null, "must be text.");
            case "number":
                if (v.ValueKind == JsonValueKind.Number) return (JsonValue.Create(v.GetDouble()), null);
                if (v.ValueKind == JsonValueKind.String && double.TryParse(v.GetString(), NumberStyles.Float, CultureInfo.InvariantCulture, out var d))
                    return (JsonValue.Create(d), null);
                return (null, "must be a number.");
            case "date":
                return v.ValueKind == JsonValueKind.String && DateOnly.TryParseExact(v.GetString(), "yyyy-MM-dd", out var date)
                    ? (JsonValue.Create(date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)), null)
                    : (null, "must be a date (yyyy-MM-dd).");
            case "checkbox":
                if (v.ValueKind is JsonValueKind.True or JsonValueKind.False) return (JsonValue.Create(v.GetBoolean()), null);
                if (v.ValueKind == JsonValueKind.String && bool.TryParse(v.GetString(), out var b)) return (JsonValue.Create(b), null);
                return (null, "must be true or false.");
            case "select":
                return v.ValueKind == JsonValueKind.String && options.Contains(v.GetString())
                    ? (JsonValue.Create(v.GetString()), null)
                    : (null, $"must be one of: {string.Join(", ", options)}.");
            case "multiselect":
                if (v.ValueKind != JsonValueKind.Array) return (null, "must be a list.");
                var picked = v.EnumerateArray().Select(e => e.ValueKind == JsonValueKind.String ? e.GetString() : null).ToList();
                if (picked.Any(p => p is null || !options.Contains(p))) return (null, $"values must be from: {string.Join(", ", options)}.");
                return (new JsonArray(picked.Distinct().Select(p => (JsonNode?)JsonValue.Create(p)).ToArray()), null);
            default:
                return (null, "has an unknown field type.");
        }
    }
}
