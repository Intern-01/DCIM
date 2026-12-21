using System.Globalization;
using System.Security;
using System.Text;
using Dcim.Api.Common.Errors;
using netDxf;
using netDxf.Entities;

namespace Dcim.Api.Modules.FloorPlans;

/// <summary>
/// Turns a DXF drawing into a plain SVG for the floor plan background (netDxf 2023.11.10, MIT).
/// Draws lines, polylines, circles, arcs, ellipses, splines and text; block references are exploded.
/// Hatches, dimensions and images are skipped. Y is flipped (DXF y points up, SVG y points down).
/// </summary>
public static class DxfToSvg
{
    public const int MaxEntities = 200_000;
    private static readonly CultureInfo Inv = CultureInfo.InvariantCulture;

    public static string Convert(Stream dxf)
    {
        using var ms = new MemoryStream();
        dxf.CopyTo(ms);
        ms.Position = 0;
        DxfDocument? doc;
        try { doc = DxfDocument.Load(ms); }
        catch (Exception e) { throw ApiException.Invalid("file", $"Could not read this DXF file ({e.Message}). Save it as DXF 2000 or newer and try again."); }
        if (doc is null) throw ApiException.Invalid("file", "Could not read this DXF file. Save it as DXF 2000 or newer and try again.");

        var shapes = new List<(List<Vector2> Points, bool Closed)>();
        var texts = new List<(Vector2 At, double Height, string Text)>();
        var count = 0;
        foreach (var e in doc.Entities.All) Collect(e, shapes, texts, ref count, 0);
        if (shapes.Count == 0 && texts.Count == 0) throw ApiException.Invalid("file", "The DXF file has nothing to draw.");

        var all = shapes.SelectMany(s => s.Points).Concat(texts.Select(t => t.At)).ToList();
        double minX = all.Min(p => p.X), maxX = all.Max(p => p.X), minY = all.Min(p => p.Y), maxY = all.Max(p => p.Y);
        var w = Math.Max(maxX - minX, 1e-6);
        var h = Math.Max(maxY - minY, 1e-6);
        string X(double x) => (x - minX).ToString("0.###", Inv);
        string Y(double y) => (maxY - y).ToString("0.###", Inv);

        var sb = new StringBuilder();
        sb.Append($"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {w.ToString("0.###", Inv)} {h.ToString("0.###", Inv)}\" ");
        sb.Append($"data-min-x=\"{minX.ToString(Inv)}\" data-min-y=\"{minY.ToString(Inv)}\" preserveAspectRatio=\"xMidYMid meet\">\n");
        sb.Append("<g fill=\"none\" stroke=\"#334155\" stroke-width=\"1\" vector-effect=\"non-scaling-stroke\" stroke-linecap=\"round\" stroke-linejoin=\"round\">\n");
        foreach (var (pts, closed) in shapes)
        {
            if (pts.Count < 2) continue;
            sb.Append(closed ? "<polygon points=\"" : "<polyline points=\"");
            sb.AppendJoin(' ', pts.Select(p => X(p.X) + "," + Y(p.Y)));
            sb.Append("\" vector-effect=\"non-scaling-stroke\"/>\n");
        }
        sb.Append("</g>\n<g fill=\"#334155\" font-family=\"Segoe UI, Arial, sans-serif\">\n");
        foreach (var (at, height, text) in texts)
            sb.Append($"<text x=\"{X(at.X)}\" y=\"{Y(at.Y)}\" font-size=\"{Math.Max(height, 1e-3).ToString("0.###", Inv)}\">{SecurityElement.Escape(text)}</text>\n");
        sb.Append("</g>\n</svg>\n");
        return sb.ToString();
    }

    private static void Collect(EntityObject e, List<(List<Vector2>, bool)> shapes, List<(Vector2, double, string)> texts, ref int count, int depth)
    {
        if (++count > MaxEntities) throw ApiException.Invalid("file", $"The drawing has more than {MaxEntities:N0} objects. Simplify it or upload a PDF instead.");
        if (!e.IsVisible) return;
        switch (e)
        {
            case Line l:
                shapes.Add(([V(l.StartPoint), V(l.EndPoint)], false));
                break;
            case Polyline2D p:
                shapes.Add((p.PolygonalVertexes(8), p.IsClosed));
                break;
            case Polyline3D p:
                shapes.Add((p.Vertexes.Select(V).ToList(), p.IsClosed));
                break;
            case Circle c:
                shapes.Add((ArcPoints(c.Center, c.Radius, 0, 360, 48), true));
                break;
            case Arc a:
                var end = a.EndAngle < a.StartAngle ? a.EndAngle + 360 : a.EndAngle;
                shapes.Add((ArcPoints(a.Center, a.Radius, a.StartAngle, end, Math.Max(4, (int)((end - a.StartAngle) / 7.5))), false));
                break;
            case Ellipse el:
                var local = el.PolygonalVertexes(48);
                var rot = el.Rotation * Math.PI / 180;
                shapes.Add((local.Select(v => new Vector2(el.Center.X + v.X * Math.Cos(rot) - v.Y * Math.Sin(rot),
                                                          el.Center.Y + v.X * Math.Sin(rot) + v.Y * Math.Cos(rot))).ToList(), false));
                break;
            case Spline s:
                shapes.Add((s.PolygonalVertexes(32).Select(V).ToList(), s.IsClosed));
                break;
            case Text t when !string.IsNullOrWhiteSpace(t.Value):
                texts.Add((V(t.Position), t.Height, t.Value));
                break;
            case MText m when !string.IsNullOrWhiteSpace(m.Value):
                var plain = m.PlainText().Split('\n', StringSplitOptions.RemoveEmptyEntries).FirstOrDefault() ?? "";
                if (plain.Length > 0) texts.Add((V(m.Position), m.Height, plain));
                break;
            case Insert i when depth < 8:
                foreach (var child in i.Explode()) Collect(child, shapes, texts, ref count, depth + 1);
                break;
        }
    }

    private static Vector2 V(Vector3 v) => new(v.X, v.Y);

    private static List<Vector2> ArcPoints(Vector3 c, double r, double startDeg, double endDeg, int segments)
    {
        var pts = new List<Vector2>(segments + 1);
        for (var k = 0; k <= segments; k++)
        {
            var a = (startDeg + (endDeg - startDeg) * k / segments) * Math.PI / 180;
            pts.Add(new Vector2(c.X + r * Math.Cos(a), c.Y + r * Math.Sin(a)));
        }
        return pts;
    }
}
