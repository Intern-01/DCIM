using Dcim.Api.Database.Entities;

namespace Dcim.Api.Modules.FloorPlans;

/// <summary>Size of one asset in mm; a null part follows the model.</summary>
public record SizeDto(double? WidthMm = null, double? DepthMm = null, double? HeightMm = null)
{
    public static SizeDto Of(Item i) => new(i.WidthMm, i.DepthMm, i.HeightMm);
    public static SizeDto Of(ItemModel? m) => new(m?.WidthMm, m?.DepthMm, m?.HeightMm);
}

/// <summary>A rectangle on the floor in tiles: top-left corner and size at true scale, so parts of tiles are normal.</summary>
public readonly record struct TileRect(double Col, double Row, double Cols, double Rows)
{
    /// <summary>About 1 mm: objects standing side by side touch, they do not overlap.</summary>
    public const double Tolerance = 0.002;
    public double Right => Col + Cols;    // exclusive
    public double Bottom => Row + Rows;   // exclusive
    public bool Overlaps(TileRect o) => Col < o.Right - Tolerance && o.Col < Right - Tolerance && Row < o.Bottom - Tolerance && o.Row < Bottom - Tolerance;
    public bool Inside(int gridCols, int gridRows) => Col >= -Tolerance && Row >= -Tolerance && Right <= gridCols + Tolerance && Bottom <= gridRows + Tolerance;
}

/// <summary>
/// Grid maths for floor plans (plan steps 3.1 and 3.3). The grid has ceil(length / tile) columns and ceil(width / tile) rows.
/// An object's grid_col/grid_row is the top-left corner of its footprint after rotation. Footprint in tiles =
/// width / tile × depth / tile, swapped at 90° and 270°; it is the true size, not rounded to whole tiles. Rotation 0 means the front faces down the grid (towards higher rows).
/// </summary>
public static class FloorPlanGeometry
{
    public const double MmPerU = 44.45;
    public const double CabinetPlinthMm = 100;

    /// <summary>Classes that can stand on the floor plan. Sensors are pins: they are placed but take no tiles.</summary>
    public static readonly string[] PlaceableClasses =
        [ItemClasses.Cabinet, ItemClasses.Ups, ItemClasses.FloorPdu, ItemClasses.Crac, ItemClasses.Generator, ItemClasses.Sensor];

    public static bool IsPlaceable(string itemClass) => PlaceableClasses.Contains(itemClass);
    public static bool TakesTiles(string itemClass) => itemClass != ItemClasses.Sensor;

    public static int GridCount(double metres, double tile) => Math.Max(1, (int)Math.Ceiling(metres / tile - 1e-9));

    /// <summary>Tiles from their stored column, row pairs.</summary>
    public static List<TileDto> Tiles(int[] pairs) => pairs.Chunk(2).Where(p => p.Length == 2).Select(p => new TileDto(p[0], p[1])).ToList();

    /// <summary>The stored pairs without those outside a grid of this size.</summary>
    public static int[] InsideOnly(int[] pairs, int cols, int rows) =>
        pairs.Chunk(2).Where(p => p.Length == 2 && p[0] < cols && p[1] < rows).SelectMany(p => p).ToArray();

    /// <summary>Tiles as stored: 4 decimals is well under a millimetre.</summary>
    public static double Round(double tiles) => Math.Round(tiles, 4);

    /// <summary>Width × depth in mm: the asset's own, else the model's, else a sensible default for the class.</summary>
    public static (double WidthMm, double DepthMm) SizeMm(string itemClass, ItemModel? model, SizeDto? own = null)
    {
        var (w, d) = itemClass switch
        {
            ItemClasses.Cabinet => (600d, 1200d),
            ItemClasses.Ups => (1200d, 850d),
            ItemClasses.FloorPdu => (800d, 900d),
            ItemClasses.Crac => (1800d, 900d),
            ItemClasses.Generator => (5000d, 1800d),
            _ => (100d, 100d),
        };
        return (own?.WidthMm ?? (model?.WidthMm is > 0 ? model.WidthMm.Value : w), own?.DepthMm ?? (model?.DepthMm is > 0 ? model.DepthMm.Value : d));
    }

    /// <summary>Height in mm: the asset's own, else the model's, else a default. A cabinet without one: total U × 44.45 mm + 100 mm plinth/top.</summary>
    public static double HeightMm(string itemClass, ItemModel? model, int? totalU, SizeDto? own = null) => itemClass switch
    {
        _ when own?.HeightMm is { } h => h,
        _ when model?.HeightMm is > 0 => model.HeightMm.Value,
        ItemClasses.Cabinet => Math.Round((totalU ?? model?.TotalU ?? 42) * MmPerU + CabinetPlinthMm, 1),
        ItemClasses.Generator => 2200,
        ItemClasses.Sensor => 0,
        _ => 1950,
    };

    public static (double Cols, double Rows) Footprint(string itemClass, ItemModel? model, double tile, int rotationDeg, SizeDto? own = null)
    {
        if (!TakesTiles(itemClass)) return (1, 1);
        var (w, d) = SizeMm(itemClass, model, own);
        var cols = Round(w / 1000 / tile);
        var rows = Round(d / 1000 / tile);
        return rotationDeg is 90 or 270 ? (rows, cols) : (cols, rows);
    }

    /// <summary>A, B … Z, AA, AB …</summary>
    public static string ColumnLetters(int index)
    {
        var s = "";
        for (var n = index + 1; n > 0; n = (n - 1) / 26) s = (char)('A' + (n - 1) % 26) + s;
        return s;
    }

    /// <summary>Column labels in grid order (left → right) and row labels (top → bottom), counted from the origin corner.</summary>
    public static (List<string> Columns, List<string> Rows) Labels(int cols, int rows, string originCorner)
    {
        var fromRight = originCorner is "top_right" or "bottom_right";
        var fromBottom = originCorner is "bottom_left" or "bottom_right";
        var c = Enumerable.Range(0, cols).Select(i => ColumnLetters(fromRight ? cols - 1 - i : i)).ToList();
        var r = Enumerable.Range(0, rows).Select(i => (fromBottom ? rows - i : i + 1).ToString()).ToList();
        return (c, r);
    }

    public static string TileLabel(int col, int row, int cols, int rows, string originCorner)
    {
        var fromRight = originCorner is "top_right" or "bottom_right";
        var fromBottom = originCorner is "bottom_left" or "bottom_right";
        return ColumnLetters(fromRight ? cols - 1 - col : col) + (fromBottom ? rows - row : row + 1);
    }

    /// <summary>First and last tile the object stands on, even if only partly.</summary>
    public static string RangeLabel(TileRect r, int cols, int rows, string origin)
    {
        static int First(double at, int count) => Math.Clamp((int)Math.Floor(at + TileRect.Tolerance), 0, count - 1);
        static int Last(double end, int count) => Math.Clamp((int)Math.Ceiling(end - TileRect.Tolerance) - 1, 0, count - 1);
        var a = TileLabel(First(r.Col, cols), First(r.Row, rows), cols, rows, origin);
        var b = TileLabel(Last(r.Right, cols), Last(r.Bottom, rows), cols, rows, origin);
        return a == b ? a : $"{a}–{b}";
    }
}
