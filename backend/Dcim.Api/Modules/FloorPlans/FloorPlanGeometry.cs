using Dcim.Api.Database.Entities;

namespace Dcim.Api.Modules.FloorPlans;

/// <summary>A rectangle of tiles: top-left column/row and size in tiles.</summary>
public readonly record struct TileRect(int Col, int Row, int Cols, int Rows)
{
    public int Right => Col + Cols;    // exclusive
    public int Bottom => Row + Rows;   // exclusive
    public bool Overlaps(TileRect o) => Col < o.Right && o.Col < Right && Row < o.Bottom && o.Row < Bottom;
    public bool Inside(int gridCols, int gridRows) => Col >= 0 && Row >= 0 && Right <= gridCols && Bottom <= gridRows;
}

/// <summary>
/// Grid maths for floor plans (plan steps 3.1 and 3.3). The grid has ceil(length / tile) columns and ceil(width / tile) rows.
/// An object's grid_col/grid_row is the top-left tile of its footprint after rotation. Footprint in tiles =
/// ceil(width / tile) × ceil(depth / tile), swapped at 90° and 270°. Rotation 0 means the front faces down the grid (towards higher rows).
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

    /// <summary>Width × depth in mm, from the model or a sensible default for the class.</summary>
    public static (double WidthMm, double DepthMm) SizeMm(string itemClass, ItemModel? model)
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
        return (model?.WidthMm is > 0 ? model.WidthMm.Value : w, model?.DepthMm is > 0 ? model.DepthMm.Value : d);
    }

    /// <summary>Height in mm. Cabinets: total U × 44.45 mm + 100 mm plinth/top.</summary>
    public static double HeightMm(string itemClass, ItemModel? model, int? totalU) => itemClass switch
    {
        ItemClasses.Cabinet => Math.Round((totalU ?? model?.TotalU ?? 42) * MmPerU + CabinetPlinthMm, 1),
        _ when model?.HeightMm is > 0 => model.HeightMm.Value,
        ItemClasses.Generator => 2200,
        ItemClasses.Sensor => 0,
        _ => 1950,
    };

    public static (int Cols, int Rows) Footprint(string itemClass, ItemModel? model, double tile, int rotationDeg)
    {
        if (!TakesTiles(itemClass)) return (1, 1);
        var (w, d) = SizeMm(itemClass, model);
        var cols = GridCount(w / 1000, tile);
        var rows = GridCount(d / 1000, tile);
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

    public static string RangeLabel(TileRect r, int cols, int rows, string origin)
    {
        var a = TileLabel(r.Col, r.Row, cols, rows, origin);
        var b = TileLabel(r.Right - 1, r.Bottom - 1, cols, rows, origin);
        return a == b ? a : $"{a}–{b}";
    }
}
