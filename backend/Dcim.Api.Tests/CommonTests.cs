using Dcim.Api.Common.Files;
using Dcim.Api.Common.Paging;
using Dcim.Api.Database;
using Dcim.Api.Database.Entities;
using Microsoft.Extensions.DependencyInjection;

namespace Dcim.Api.Tests;

public class SnakeCaseTests
{
    [Theory]
    [InlineData("UPosition", "u_position")]
    [InlineData("V3AuthSecret", "v3_auth_secret")]
    [InlineData("AreaM2", "area_m2")]
    [InlineData("ZeroUSide", "zero_u_side")]
    [InlineData("MgmtIp", "mgmt_ip")]
    [InlineData("TotalU", "total_u")]
    [InlineData("CalibX1", "calib_x1")]
    [InlineData("Name", "name")]
    public void Converts_property_names(string input, string expected) => Assert.Equal(expected, DcimDbContext.ToSnakeCase(input));
}

public class PagingTests
{
    private static readonly IQueryable<Location> Data = new[]
    {
        new Location { Id = 1, Name = "Charlie" }, new Location { Id = 2, Name = "Alpha" }, new Location { Id = 3, Name = "Bravo" },
    }.AsQueryable();

    [Fact]
    public void Sorts_by_camelCase_name_ascending_and_descending()
    {
        Assert.Equal(["Alpha", "Bravo", "Charlie"], PagingExtensions.ApplySort(Data, "name").Select(l => l.Name));
        Assert.Equal(["Charlie", "Bravo", "Alpha"], PagingExtensions.ApplySort(Data, "-name").Select(l => l.Name));
    }

    [Fact]
    public void Rows_with_the_same_value_keep_one_order_over_the_pages()
    {
        var same = new[] { new Location { Id = 3, Name = "A" }, new Location { Id = 1, Name = "B" }, new Location { Id = 2, Name = "A" } }.AsQueryable();
        Assert.Equal([2L, 3L, 1L], PagingExtensions.ApplySort(same, "name").Select(l => l.Id));
        Assert.Equal([1L, 2L, 3L], PagingExtensions.ApplySort(same, "-name").Select(l => l.Id));
    }

    [Fact]
    public void Unknown_sort_falls_back_to_default()
    {
        Assert.Equal([1L, 2L, 3L], PagingExtensions.ApplySort(Data, "nope").Select(l => l.Id));
    }

    [Fact]
    public void Page_size_is_clamped()
    {
        Assert.Equal(500, new PageRequest(1, 10_000).SafePageSize);
        Assert.Equal(1, new PageRequest(-3, 10).SafePage);
    }
}

[Collection(ApiCollection.Name)]
public class FileStorageTests(DcimApiFactory factory)
{
    [Fact]
    public async Task Saves_reads_and_deletes_a_file_inside_storage()
    {
        var storage = factory.Services.GetRequiredService<IFileStorage>();
        using var content = new MemoryStream("hello"u8.ToArray());
        var path = await storage.SaveAsync("attachments", "datasheet.PDF", content, TestContext.Current.CancellationToken);

        Assert.StartsWith("attachments/", path);
        Assert.EndsWith(".pdf", path);
        Assert.True(storage.Exists(path));
        using (var reader = new StreamReader(storage.OpenRead(path))) Assert.Equal("hello", await reader.ReadToEndAsync(TestContext.Current.CancellationToken));
        storage.Delete(path);
        Assert.False(storage.Exists(path));
    }

    [Fact]
    public void Refuses_paths_outside_storage()
    {
        var storage = factory.Services.GetRequiredService<IFileStorage>();
        Assert.Throws<UnauthorizedAccessException>(() => storage.OpenRead("../../appsettings.json"));
    }

    [Fact]
    public async Task Refuses_unknown_categories()
    {
        var storage = factory.Services.GetRequiredService<IFileStorage>();
        await Assert.ThrowsAsync<ArgumentException>(() => storage.SaveAsync("../etc", "x.txt", new MemoryStream(), TestContext.Current.CancellationToken));
    }
}
