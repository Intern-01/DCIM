using Dcim.Api.Common.Paging;
using Dcim.Api.Common.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Dcim.Api.Modules.Admin;

[ApiController]
[Route("api")]
[Tags("Admin")]
[Authorize(Policy = Policies.Viewer)]
public class AdminController(AdminService admin, SettingsService settings) : ControllerBase
{
    // ---- pick-lists ----
    /// <summary>Values offered in the item drop-downs (customer, department, function, vendor…).</summary>
    [HttpGet("picklists")]
    public Task<List<PicklistDto>> Picklists([FromQuery] string? listType, CancellationToken ct) => admin.PicklistsAsync(listType, ct);

    [HttpPost("picklists")]
    [Authorize(Policy = Policies.Admin)]
    public Task<PicklistDto> CreatePicklist(PicklistWriteDto dto, CancellationToken ct) => admin.CreatePicklistAsync(dto, ct);

    [HttpPut("picklists/{id:long}")]
    [Authorize(Policy = Policies.Admin)]
    public Task<PicklistDto> UpdatePicklist(long id, PicklistWriteDto dto, CancellationToken ct) => admin.UpdatePicklistAsync(id, dto, ct);

    [HttpDelete("picklists/{id:long}")]
    [Authorize(Policy = Policies.Admin)]
    public async Task<IActionResult> DeletePicklist(long id, CancellationToken ct)
    {
        await admin.DeletePicklistAsync(id, ct);
        return NoContent();
    }

    // ---- custom fields ----
    /// <summary>Admin-defined item fields; <c>class</c> keeps the ones that apply to that item class.</summary>
    [HttpGet("custom-fields")]
    public Task<List<CustomFieldDto>> CustomFields([FromQuery(Name = "class")] string? itemClass, CancellationToken ct) =>
        admin.CustomFieldsAsync(itemClass, ct);

    [HttpGet("custom-fields/{id:long}")]
    public Task<CustomFieldDto> CustomField(long id, CancellationToken ct) => admin.GetCustomFieldAsync(id, ct);

    [HttpPost("custom-fields")]
    [Authorize(Policy = Policies.Admin)]
    public async Task<ActionResult<CustomFieldDto>> CreateCustomField(CustomFieldWriteDto dto, CancellationToken ct)
    {
        var created = await admin.CreateCustomFieldAsync(dto, ct);
        return CreatedAtAction(nameof(CustomField), new { id = created.Id }, created);
    }

    [HttpPut("custom-fields/{id:long}")]
    [Authorize(Policy = Policies.Admin)]
    public Task<CustomFieldDto> UpdateCustomField(long id, CustomFieldWriteDto dto, CancellationToken ct) =>
        admin.UpdateCustomFieldAsync(id, dto, ct);

    /// <summary>Deletes the field and the values items hold for it.</summary>
    [HttpDelete("custom-fields/{id:long}")]
    [Authorize(Policy = Policies.Admin)]
    public async Task<IActionResult> DeleteCustomField(long id, CancellationToken ct)
    {
        await admin.DeleteCustomFieldAsync(id, ct);
        return NoContent();
    }

    // ---- required fields ----
    [HttpGet("required-fields")]
    public Task<RequiredFieldsDto> RequiredFields(CancellationToken ct) => admin.RequiredFieldsAsync(ct);

    [HttpGet("required-fields/{itemClass}")]
    public Task<List<string>> RequiredFieldsOf(string itemClass, CancellationToken ct) => admin.RequiredFieldsAsync(itemClass, ct);

    /// <summary>Replaces the required built-in fields of one item class.</summary>
    [HttpPut("required-fields/{itemClass}")]
    [Authorize(Policy = Policies.Admin)]
    public Task<List<string>> SetRequiredFields(string itemClass, List<string> fields, CancellationToken ct) =>
        admin.SetRequiredFieldsAsync(itemClass, fields, ct);

    // ---- settings ----
    /// <summary>Every system setting with its value or default. Secrets are never returned.</summary>
    [HttpGet("settings")]
    [Authorize(Policy = Policies.Admin)]
    public Task<List<SettingDto>> Settings(CancellationToken ct) => settings.ListAsync(ct);

    /// <summary>Changes the keys sent. "" clears a value; a secret sent as null is kept.</summary>
    [HttpPut("settings")]
    [Authorize(Policy = Policies.Admin)]
    public Task<List<SettingDto>> UpdateSettings(Dictionary<string, string?> changes, CancellationToken ct) =>
        settings.UpdateAsync(changes, ct);

    /// <summary>The warning and critical limits the screens colour by (rack inlet temperature, power and U used).</summary>
    [HttpGet("settings/display")]
    public Task<DisplaySettingsDto> DisplaySettings(CancellationToken ct) => settings.DisplayAsync(ct);

    // ---- audit log ----
    /// <summary>Change log, newest first. <c>search</c> looks in the field name and the old and new values.</summary>
    [HttpGet("audit")]
    [Authorize(Policy = Policies.Admin)]
    public Task<PagedResult<AuditEntryDto>> Audit(
        [FromQuery] string? entityType, [FromQuery] string? entityId, [FromQuery] string? user, [FromQuery] string? action,
        [FromQuery] string? search, [FromQuery] DateTimeOffset? from, [FromQuery] DateTimeOffset? to,
        [FromQuery] int page = 1, [FromQuery] int pageSize = 50, CancellationToken ct = default) =>
        admin.AuditAsync(entityType, entityId, user, action, search, from, to, new PageRequest(page, pageSize), ct);

    /// <summary>The tables and users that appear in the log, for the filter lists.</summary>
    [HttpGet("audit/facets")]
    [Authorize(Policy = Policies.Admin)]
    public Task<AuditFacetsDto> AuditFacets(CancellationToken ct) => admin.AuditFacetsAsync(ct);
}
