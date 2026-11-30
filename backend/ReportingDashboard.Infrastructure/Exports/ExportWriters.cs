using System.Globalization;
using System.Net;
using System.Text;
using System.Text.Json;
using ClosedXML.Excel;
using MigraDoc.DocumentObjectModel;
using MigraDoc.DocumentObjectModel.Shapes.Charts;
using MigraDoc.DocumentObjectModel.Tables;
using MigraDoc.Rendering;
using PdfSharp.Fonts;
using ReportingDashboard.Application.Ai;
using ReportingDashboard.Application.Reports;
using ReportingDashboard.Application.Services;

namespace ReportingDashboard.Infrastructure.Exports;

internal static class ExportFormatting
{
    public static readonly CultureInfo Us = CultureInfo.GetCultureInfo("en-US");

    public static string Display(ColumnDefinition col, object? value) => value switch
    {
        null => "",
        DateTime d => d.ToString("MM/dd/yyyy", Us),
        decimal m when col.Type == ColumnType.Currency => m.ToString("C2", Us),
        decimal m => m.ToString("N0", Us),
        int i => i.ToString("N0", Us),
        _ => value.ToString() ?? "",
    };

    public static string Invariant(object? value) => value switch
    {
        null => "",
        DateTime d => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        decimal m => m.ToString(CultureInfo.InvariantCulture),
        int i => i.ToString(CultureInfo.InvariantCulture),
        _ => value.ToString() ?? "",
    };

    public static string Value(decimal v, string format) => format == "percent" ? v.ToString("0.#", Us) + "%" : v.ToString("N0", Us);

    public static string FileName(ExportDocument doc, string ext)
    {
        var safe = new string(doc.Title.Select(c => char.IsLetterOrDigit(c) ? c : '_').ToArray()).Trim('_');
        while (safe.Contains("__")) safe = safe.Replace("__", "_");
        var suffix = doc.Kind == "analytics" ? "_Analytics" : "";
        return $"{(safe.Length == 0 ? "report" : safe)}{suffix}_{doc.GeneratedAt:yyyyMMdd_HHmm}.{ext}";
    }

    public static bool IsNumeric(ColumnDefinition c) => c.Type is ColumnType.Currency or ColumnType.Number;

    public static IEnumerable<(string Section, InsightItem Item)> AiSections(ReportAiAnalysis a) =>
        a.KeyFindings.Select(i => ("Key findings", i))
            .Concat(a.Trends.Select(i => ("Trends", i)))
            .Concat(a.BusinessUnitComparison.Select(i => ("Business unit comparison", i)))
            .Concat(a.UnusualPatterns.Select(i => ("Unusual patterns", i)))
            .Concat(a.RiskIndicators.Select(i => ("Risk indicators", i)))
            .Concat(a.Recommendations.Select(i => ("Recommendations", i)));

    public const string DemoNote = "Demo data — deterministic sample records, not a production database.";
}

public sealed class CsvExportWriter : IExportWriter
{
    public string Format => ExportFormats.Csv;

    public ExportFile Write(ExportDocument doc)
    {
        var sb = new StringBuilder();
        void Line(params string[] cells) => sb.Append(string.Join(",", cells.Select(Escape))).Append("\r\n");

        if (doc.Kind == "analytics" && doc.Analytics is { } a)
        {
            Line(doc.Title); Line("Generated", doc.GeneratedAt.ToString("u")); Line("Filters", doc.FilterSummary); Line("Records", a.TotalRecords.ToString(CultureInfo.InvariantCulture)); Line(ExportFormatting.DemoNote);
            sb.Append("\r\n"); Line("KPI", "Value");
            foreach (var k in a.Kpis) Line(k.Label, k.Display);
            foreach (var c in a.Charts)
            {
                sb.Append("\r\n"); Line(c.Title);
                Line(["Label", .. c.SeriesNames]);
                foreach (var p in c.Points) Line([p.Label, .. p.Values.Select(v => v.ToString(CultureInfo.InvariantCulture))]);
            }
            if (doc.Analysis is { } an)
            {
                sb.Append("\r\n"); Line("AI analysis", an.Mode == "live" ? "Live AI" : "Demo (deterministic)"); Line("Executive summary", an.ExecutiveSummary);
                foreach (var (section, item) in ExportFormatting.AiSections(an)) Line(section, item.Title, item.Detail);
            }
            sb.Append("\r\n"); Line("Report data");
        }

        Line(doc.Columns.Select(c => c.Column.Header).ToArray());
        foreach (var row in doc.Rows)
        {
            Line(doc.Columns.Select(c =>
            {
                var raw = ExportFormatting.Invariant(row.GetValueOrDefault(c.Column.Key));
                // Neutralise spreadsheet formula injection for text values.
                if (!ExportFormatting.IsNumeric(c.Column) && raw.Length > 0 && "=+-@\t\r".Contains(raw[0])) raw = "'" + raw;
                return raw;
            }).ToArray());
        }
        var bytes = Encoding.UTF8.GetPreamble().Concat(Encoding.UTF8.GetBytes(sb.ToString())).ToArray();
        return new ExportFile { Content = bytes, ContentType = "text/csv; charset=utf-8", FileName = ExportFormatting.FileName(doc, "csv"), RowCount = doc.Rows.Count };
    }

    public static string Escape(string value) =>
        value.IndexOfAny([',', '"', '\r', '\n']) >= 0 ? "\"" + value.Replace("\"", "\"\"") + "\"" : value;
}

public sealed class JsonExportWriter : IExportWriter
{
    public string Format => ExportFormats.Json;

    public ExportFile Write(ExportDocument doc)
    {
        var payload = new
        {
            report = doc.ReportName,
            title = doc.Title,
            generatedAt = doc.GeneratedAt,
            filters = doc.FilterSummary,
            demoData = true,
            columns = doc.Columns.Select(c => new { key = c.Column.Key, header = c.Column.Header, type = c.Column.Type.ToString().ToLowerInvariant() }),
            kpis = doc.Analytics?.Kpis.Select(k => new { k.Key, k.Label, k.Value, k.Display }),
            charts = doc.Analytics?.Charts.Select(c => new { c.Key, c.Title, c.Type, series = c.SeriesNames, points = c.Points.Select(p => new { p.Label, p.Values }) }),
            analysis = doc.Analysis,
            rowCount = doc.Rows.Count,
            rows = doc.Rows.Select(r => doc.Columns.ToDictionary(c => c.Column.Key, c => r.GetValueOrDefault(c.Column.Key) is DateTime d ? d.ToString("yyyy-MM-dd") : r.GetValueOrDefault(c.Column.Key))),
        };
        var bytes = JsonSerializer.SerializeToUtf8Bytes(payload, new JsonSerializerOptions { WriteIndented = true, PropertyNamingPolicy = JsonNamingPolicy.CamelCase });
        return new ExportFile { Content = bytes, ContentType = "application/json", FileName = ExportFormatting.FileName(doc, "json"), RowCount = doc.Rows.Count };
    }
}

/// <summary>Print-ready HTML (repeating table headers, page orientation). The UI prints it through a hidden iframe.</summary>
public sealed class HtmlExportWriter : IExportWriter
{
    public string Format => ExportFormats.Html;
    private static string H(string s) => WebUtility.HtmlEncode(s);

    public ExportFile Write(ExportDocument doc)
    {
        var total = doc.Columns.Sum(c => c.Width);
        var sb = new StringBuilder();
        sb.Append("<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>").Append(H(doc.Title)).Append("</title><style>")
          .Append($"@page{{size:letter {doc.Orientation};margin:12mm}}")
          .Append("body{font-family:'Segoe UI',Roboto,Arial,sans-serif;color:#1f2937;margin:0;padding:16px;font-size:11px}")
          .Append("h1{font-size:18px;margin:0 0 4px;color:#111827}h2{font-size:14px;margin:18px 0 8px;color:#312e81}h3{font-size:12px;margin:10px 0 4px}.meta{color:#6b7280;margin-bottom:10px}")
          .Append(".kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.kpi{border:1px solid #e5e7eb;border-radius:8px;padding:8px}.kpi b{display:block;font-size:18px}")
          .Append(".charts{display:grid;grid-template-columns:1fr 1fr;gap:12px}.chart{border:1px solid #e5e7eb;border-radius:8px;padding:8px;page-break-inside:avoid}")
          .Append(".bar{display:flex;align-items:center;gap:6px;margin:2px 0}.bar span{width:38%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.bar i{display:block;height:9px;background:#6d5dfc;border-radius:3px}")
          .Append(".ai li{margin:3px 0}table{width:100%;border-collapse:collapse;table-layout:fixed}thead{display:table-header-group}")
          .Append("th{background:#eef2ff;color:#312e81;text-align:left;padding:6px;border-bottom:2px solid #c7d2fe;font-weight:600}")
          .Append("td{padding:5px 6px;border-bottom:1px solid #e5e7eb;overflow-wrap:anywhere}tr:nth-child(even) td{background:#f9fafb}.num{text-align:right}")
          .Append("tr{page-break-inside:avoid}footer{margin-top:10px;color:#9ca3af}.break{page-break-before:always}</style></head><body>")
          .Append("<h1>").Append(H(doc.Title)).Append("</h1><div class=\"meta\">")
          .Append($"Generated {doc.GeneratedAt.ToLocalTime():MMM d, yyyy h:mm tt} · {doc.Rows.Count:N0} records · ").Append(H(doc.FilterSummary)).Append(" · ").Append(ExportFormatting.DemoNote)
          .Append("</div>");

        if (doc.Kind == "analytics" && doc.Analytics is { } a)
        {
            sb.Append("<h2>Key metrics</h2><div class=\"kpis\">");
            foreach (var k in a.Kpis) sb.Append("<div class=\"kpi\">").Append(H(k.Label)).Append("<b>").Append(H(k.Display)).Append("</b></div>");
            sb.Append("</div><h2>Analytics</h2><div class=\"charts\">");
            foreach (var c in a.Charts)
            {
                sb.Append("<div class=\"chart\"><h3>").Append(H(c.Title)).Append("</h3>");
                var max = c.Points.Count == 0 ? 1 : Math.Max(1, c.Points.Max(p => p.Values.Sum()));
                foreach (var p in c.Points)
                {
                    var v = p.Values.Sum();
                    sb.Append($"<div class=\"bar\"><span>{H(p.Label)}</span><i style=\"width:{(double)(v / max) * 45:0.#}%\"></i>{H(string.Join(" / ", p.Values.Select(x => ExportFormatting.Value(x, c.Format))))}</div>");
                }
                sb.Append("</div>");
            }
            sb.Append("</div>");
            if (doc.Analysis is { } an)
            {
                sb.Append("<h2>AI observations ").Append(an.Mode == "live" ? "(live AI)" : "(demo — deterministic)").Append("</h2><p>").Append(H(an.ExecutiveSummary)).Append("</p><div class=\"ai\">");
                foreach (var group in ExportFormatting.AiSections(an).GroupBy(x => x.Section))
                {
                    sb.Append("<h3>").Append(H(group.Key)).Append("</h3><ul>");
                    foreach (var (_, i) in group) sb.Append("<li><b>").Append(H(i.Title)).Append(":</b> ").Append(H(i.Detail)).Append("</li>");
                    sb.Append("</ul>");
                }
                sb.Append("</div>");
            }
            sb.Append("<h2 class=\"break\">Report data</h2>");
        }

        sb.Append("<table><colgroup>");
        foreach (var (_, width) in doc.Columns) sb.Append($"<col style=\"width:{width * 100.0 / total:0.##}%\">");
        sb.Append("</colgroup><thead><tr>");
        foreach (var (col, _) in doc.Columns) sb.Append($"<th class=\"{(ExportFormatting.IsNumeric(col) ? "num" : "")}\">").Append(H(col.Header)).Append("</th>");
        sb.Append("</tr></thead><tbody>");
        foreach (var row in doc.Rows)
        {
            sb.Append("<tr>");
            foreach (var (col, _) in doc.Columns)
                sb.Append($"<td class=\"{(ExportFormatting.IsNumeric(col) ? "num" : "")}\">").Append(H(ExportFormatting.Display(col, row.GetValueOrDefault(col.Key)))).Append("</td>");
            sb.Append("</tr>");
        }
        sb.Append("</tbody></table>");
        if (doc.Truncated) sb.Append("<footer>Output truncated to the export row limit.</footer>");
        sb.Append("</body></html>");
        return new ExportFile { Content = Encoding.UTF8.GetBytes(sb.ToString()), ContentType = "text/html; charset=utf-8", FileName = ExportFormatting.FileName(doc, "html"), RowCount = doc.Rows.Count };
    }
}

public sealed class ExcelExportWriter : IExportWriter
{
    public string Format => ExportFormats.Xlsx;
    private static readonly XLColor Indigo = XLColor.FromHtml("#4F46E5");

    public ExportFile Write(ExportDocument doc)
    {
        using var wb = new XLWorkbook();
        if (doc.Kind == "analytics")
        {
            Summary(wb, doc);
            Analytics(wb, doc);
            if (doc.Analysis is not null) Observations(wb, doc);
            Data(wb, doc);
        }
        else
        {
            Data(wb, doc);
            Summary(wb, doc);
            Analytics(wb, doc);
        }
        using var ms = new MemoryStream();
        wb.SaveAs(ms);
        return new ExportFile
        {
            Content = ms.ToArray(),
            ContentType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            FileName = ExportFormatting.FileName(doc, "xlsx"),
            RowCount = doc.Rows.Count,
        };
    }

    private static void Title(IXLWorksheet ws, ExportDocument doc, string subtitle)
    {
        ws.Cell(1, 1).Value = doc.Title;
        ws.Cell(1, 1).Style.Font.SetBold().Font.SetFontSize(16).Font.SetFontColor(XLColor.FromHtml("#1E1B4B"));
        ws.Cell(2, 1).Value = $"{subtitle} · Generated {doc.GeneratedAt.ToLocalTime():MMM d, yyyy h:mm tt} · {doc.FilterSummary} · {ExportFormatting.DemoNote}";
        ws.Cell(2, 1).Style.Font.SetFontColor(XLColor.FromHtml("#6B7280")).Font.SetItalic();
    }

    private static void Header(IXLRange range)
    {
        range.Style.Font.SetBold().Font.SetFontColor(XLColor.White).Fill.SetBackgroundColor(Indigo).Alignment.SetVertical(XLAlignmentVerticalValues.Center);
    }

    private static void Data(XLWorkbook wb, ExportDocument doc)
    {
        var ws = wb.Worksheets.Add("Report Data");
        const int headerRow = 4;
        var colCount = doc.Columns.Count;
        Title(ws, doc, $"{doc.Rows.Count:N0} records");
        for (var c = 0; c < colCount; c++)
        {
            var (col, width) = doc.Columns[c];
            ws.Cell(headerRow, c + 1).Value = col.Header;
            ws.Column(c + 1).Width = Math.Clamp(width / 7.0, 8, 80); // px -> Excel character units
        }
        Header(ws.Range(headerRow, 1, headerRow, colCount));
        ws.Row(headerRow).Height = 22;

        var r = headerRow + 1;
        foreach (var row in doc.Rows)
        {
            for (var c = 0; c < colCount; c++)
            {
                var (col, _) = doc.Columns[c];
                var cell = ws.Cell(r, c + 1);
                switch (row.GetValueOrDefault(col.Key))
                {
                    case null: break;
                    case DateTime d: cell.Value = d; cell.Style.DateFormat.Format = "mm/dd/yyyy"; break;
                    case decimal m: cell.Value = m; cell.Style.NumberFormat.Format = col.Type == ColumnType.Currency ? "$#,##0.00" : "#,##0"; break;
                    case int i: cell.Value = i; cell.Style.NumberFormat.Format = "#,##0"; break;
                    case var v: cell.Value = v.ToString(); break;
                }
            }
            if ((r - headerRow) % 2 == 0) ws.Range(r, 1, r, colCount).Style.Fill.SetBackgroundColor(XLColor.FromHtml("#F5F7FF"));
            r++;
        }
        var lastRow = Math.Max(headerRow, r - 1);
        ws.Range(headerRow, 1, lastRow, colCount).SetAutoFilter();
        ws.SheetView.FreezeRows(headerRow);
        ws.PageSetup.PageOrientation = doc.Orientation == "landscape" ? XLPageOrientation.Landscape : XLPageOrientation.Portrait;
        ws.PageSetup.SetRowsToRepeatAtTop(headerRow, headerRow);
        ws.PageSetup.FitToPages(1, 0);
        ws.PageSetup.Footer.Center.AddText("Page &P of &N");
    }

    private static void Summary(XLWorkbook wb, ExportDocument doc)
    {
        var ws = wb.Worksheets.Add("Summary");
        Title(ws, doc, "Summary");
        var r = 4;
        void Kv(string k, string v) { ws.Cell(r, 1).Value = k; ws.Cell(r, 1).Style.Font.SetBold(); ws.Cell(r, 2).Value = v; r++; }
        Kv("Report", doc.ReportName);
        Kv("Generated", doc.GeneratedAt.ToLocalTime().ToString("yyyy-MM-dd HH:mm"));
        Kv("Filters / search / sort", doc.FilterSummary);
        Kv("Records exported", doc.Rows.Count.ToString("N0", ExportFormatting.Us));
        Kv("Columns", string.Join(", ", doc.Columns.Select(c => c.Column.Header)));
        if (doc.Analytics?.SourceRule is { } rule) Kv("Selection rule", rule);
        Kv("Data", ExportFormatting.DemoNote);
        if (doc.Analytics is { } a)
        {
            r++;
            ws.Cell(r, 1).Value = "KPI"; ws.Cell(r, 2).Value = "Value"; ws.Cell(r, 3).Value = "Description";
            Header(ws.Range(r, 1, r, 3)); r++;
            foreach (var k in a.Kpis)
            {
                ws.Cell(r, 1).Value = k.Label;
                ws.Cell(r, 2).Value = k.Value;
                ws.Cell(r, 2).Style.NumberFormat.Format = k.Format == "percent" ? "0.0\"%\"" : "#,##0";
                ws.Cell(r, 3).Value = k.Description ?? "";
                r++;
            }
        }
        ws.Column(1).Width = 32; ws.Column(2).Width = 60; ws.Column(3).Width = 50;
        ws.Column(2).Style.Alignment.SetWrapText(true);
    }

    private static void Analytics(XLWorkbook wb, ExportDocument doc)
    {
        if (doc.Analytics is not { } a) return;
        var ws = wb.Worksheets.Add("Analytics");
        Title(ws, doc, "Analytics");
        var r = 4;
        foreach (var c in a.Charts)
        {
            ws.Cell(r, 1).Value = c.Title;
            ws.Cell(r, 1).Style.Font.SetBold().Font.SetFontSize(12);
            r++;
            ws.Cell(r, 1).Value = c.DrillField is { } f ? (doc.Columns.FirstOrDefault(x => x.Column.Key == f).Column?.Header ?? "Category") : "Period";
            for (var s = 0; s < c.SeriesNames.Count; s++) ws.Cell(r, s + 2).Value = c.SeriesNames[s];
            Header(ws.Range(r, 1, r, c.SeriesNames.Count + 1));
            r++;
            foreach (var p in c.Points)
            {
                ws.Cell(r, 1).Value = p.Label;
                for (var s = 0; s < p.Values.Count; s++)
                {
                    ws.Cell(r, s + 2).Value = p.Values[s];
                    ws.Cell(r, s + 2).Style.NumberFormat.Format = c.Format == "percent" ? "0.0\"%\"" : "#,##0";
                }
                r++;
            }
            r += 2;
        }
        ws.Column(1).Width = 36;
        for (var i = 2; i <= 4; i++) ws.Column(i).Width = 20;
    }

    private static void Observations(XLWorkbook wb, ExportDocument doc)
    {
        var an = doc.Analysis!;
        var ws = wb.Worksheets.Add("AI Observations");
        Title(ws, doc, an.Mode == "live" ? "AI observations (live AI summary over server-computed facts)" : "AI observations (demo mode — deterministic)");
        ws.Cell(4, 1).Value = "Executive summary"; ws.Cell(4, 1).Style.Font.SetBold();
        ws.Cell(4, 2).Value = an.ExecutiveSummary;
        var r = 6;
        ws.Cell(r, 1).Value = "Section"; ws.Cell(r, 2).Value = "Observation"; ws.Cell(r, 3).Value = "Detail"; ws.Cell(r, 4).Value = "Severity";
        Header(ws.Range(r, 1, r, 4)); r++;
        foreach (var (section, item) in ExportFormatting.AiSections(an))
        {
            ws.Cell(r, 1).Value = section; ws.Cell(r, 2).Value = item.Title; ws.Cell(r, 3).Value = item.Detail; ws.Cell(r, 4).Value = item.Severity;
            r++;
        }
        ws.Column(1).Width = 26; ws.Column(2).Width = 40; ws.Column(3).Width = 90; ws.Column(4).Width = 12;
        ws.Column(3).Style.Alignment.SetWrapText(true); ws.Cell(4, 2).Style.Alignment.SetWrapText(true);
    }
}

public sealed class PdfExportWriter : IExportWriter
{
    public const int MaxPdfRows = 5000;
    private static readonly object FontLock = new();
    private static bool _fontsConfigured;
    private static readonly Color Indigo = Color.FromRgb(79, 70, 229);

    public string Format => ExportFormats.Pdf;

    private static void EnsureFonts()
    {
        lock (FontLock)
        {
            if (_fontsConfigured) return;
            if (OperatingSystem.IsWindows()) GlobalFontSettings.UseWindowsFontsUnderWindows = true;
            _fontsConfigured = true;
        }
    }

    public ExportFile Write(ExportDocument doc)
    {
        EnsureFonts();
        var rows = doc.Rows.Take(MaxPdfRows).ToList();
        var document = new Document();
        document.Info.Title = doc.Title;
        document.Info.Author = "AI Reporting Dashboard";
        var normal = document.Styles[StyleNames.Normal]!;
        normal.Font.Name = "Arial";
        normal.Font.Size = 7.5;

        if (doc.Kind == "analytics" && doc.Analytics is not null)
            AnalyticsSection(document, doc);
        DataSection(document, doc, rows);

        var renderer = new PdfDocumentRenderer { Document = document };
        renderer.RenderDocument();
        using var ms = new MemoryStream();
        renderer.PdfDocument.Save(ms, false);
        return new ExportFile { Content = ms.ToArray(), ContentType = "application/pdf", FileName = ExportFormatting.FileName(doc, "pdf"), RowCount = rows.Count };
    }

    private static Section NewSection(Document document, ExportDocument doc, Orientation orientation, string subtitle)
    {
        var section = document.AddSection();
        var setup = section.PageSetup;
        setup.PageFormat = PageFormat.Letter;
        setup.Orientation = orientation;
        setup.LeftMargin = setup.RightMargin = Unit.FromCentimeter(1.3);
        setup.TopMargin = Unit.FromCentimeter(2.6);
        setup.BottomMargin = Unit.FromCentimeter(1.6);
        setup.HeaderDistance = Unit.FromCentimeter(0.8);
        setup.FooterDistance = Unit.FromCentimeter(0.6);

        var head = section.Headers.Primary.AddParagraph();
        head.AddFormattedText(doc.Title, new Font("Arial", 13) { Bold = true, Color = Color.FromRgb(30, 27, 75) });
        var sub = section.Headers.Primary.AddParagraph();
        sub.Format.Font.Size = 7;
        sub.Format.Font.Color = Color.FromRgb(107, 114, 128);
        sub.AddText($"{subtitle}  ·  Generated {doc.GeneratedAt.ToLocalTime():MMM d, yyyy h:mm tt}  ·  {Truncate(doc.FilterSummary, 180)}  ·  Demo data");

        var foot = section.Footers.Primary.AddParagraph();
        foot.Format.Alignment = ParagraphAlignment.Center;
        foot.Format.Font.Size = 7;
        foot.Format.Font.Color = Color.FromRgb(107, 114, 128);
        foot.AddText($"{doc.ReportName}  ·  Page ");
        foot.AddPageField();
        foot.AddText(" of ");
        foot.AddNumPagesField();
        return section;
    }

    private static void Heading(Section section, string text)
    {
        var p = section.AddParagraph(text);
        p.Format.Font.Size = 11;
        p.Format.Font.Bold = true;
        p.Format.Font.Color = Color.FromRgb(49, 46, 129);
        p.Format.SpaceBefore = Unit.FromPoint(10);
        p.Format.SpaceAfter = Unit.FromPoint(4);
    }

    private static void AnalyticsSection(Document document, ExportDocument doc)
    {
        var a = doc.Analytics!;
        var section = NewSection(document, doc, Orientation.Portrait, "Report analytics");
        const double width = 21.59 - 2.6;

        Heading(section, "Key metrics");
        var kpiTable = section.AddTable();
        const int perRow = 3;
        for (var i = 0; i < perRow; i++) kpiTable.AddColumn(Unit.FromCentimeter(width / perRow));
        for (var i = 0; i < a.Kpis.Count; i += perRow)
        {
            var row = kpiTable.AddRow();
            row.TopPadding = row.BottomPadding = Unit.FromPoint(5);
            for (var j = 0; j < perRow && i + j < a.Kpis.Count; j++)
            {
                var k = a.Kpis[i + j];
                var cell = row.Cells[j];
                cell.Shading.Color = Color.FromRgb(245, 247, 255);
                cell.Borders.Color = Colors.White;
                cell.Borders.Width = 3;
                var label = cell.AddParagraph(k.Label);
                label.Format.Font.Color = Color.FromRgb(107, 114, 128);
                var value = cell.AddParagraph(k.Display);
                value.Format.Font.Size = 15;
                value.Format.Font.Bold = true;
            }
        }

        Heading(section, "Charts");
        foreach (var c in a.Charts.Where(c => c.Points.Count > 0))
        {
            var title = section.AddParagraph(c.Title);
            title.Format.Font.Bold = true;
            title.Format.SpaceBefore = Unit.FromPoint(6);
            title.Format.KeepWithNext = true;
            var chart = new Chart(c.Type switch { "donut" => ChartType.Pie2D, "line" => ChartType.Line, "hbar" => ChartType.Bar2D, _ => ChartType.Column2D })
            {
                Width = Unit.FromCentimeter(width - 1),
                Height = Unit.FromCentimeter(c.Type == "hbar" ? Math.Min(9, 1.2 + c.Points.Count * 0.55) : 5.5),
            };
            var points = c.Type == "hbar" ? c.Points.Reverse().ToList() : c.Points.ToList();
            for (var s = 0; s < c.SeriesNames.Count; s++)
            {
                var series = chart.SeriesCollection.AddSeries();
                series.Name = c.SeriesNames[s];
                series.Add(points.Select(p => (double)p.Values[s]).ToArray());
                if (c.Type != "donut") series.FillFormat.Color = s == 0 ? Indigo : Color.FromRgb(239, 68, 114);
                if (c.Type == "line") { series.LineFormat.Color = Indigo; series.LineFormat.Width = 1.5; series.MarkerStyle = MarkerStyle.Circle; series.MarkerSize = 4; }
                series.HasDataLabel = c.Type is "donut" or "bar" or "hbar";
                if (series.HasDataLabel) series.DataLabel.Font.Size = 6;
            }
            var x = chart.XValues.AddXSeries();
            x.Add(points.Select(p => Truncate(p.Label, 24)).ToArray());
            if (c.Type == "donut")
            {

                chart.RightArea.AddLegend();
            }
            else
            {
                chart.XAxis.TickLabels.Font.Size = 6;
                chart.YAxis.TickLabels.Font.Size = 6;
                chart.YAxis.MajorTickMark = TickMarkType.Outside;
                chart.YAxis.HasMajorGridlines = true;
                chart.YAxis.MajorGridlines.LineFormat.Color = Color.FromRgb(229, 231, 235);
                if (c.SeriesNames.Count > 1) chart.TopArea.AddLegend();
            }
            chart.PlotArea.LineFormat.Visible = false;
            section.Add(chart);
        }

        if (doc.Analysis is { } an)
        {
            Heading(section, $"AI observations ({(an.Mode == "live" ? "live AI summary" : "demo mode — deterministic")})");
            var summary = section.AddParagraph(an.ExecutiveSummary);
            summary.Format.Font.Size = 8.5;
            summary.Format.SpaceAfter = Unit.FromPoint(4);
            foreach (var group in ExportFormatting.AiSections(an).GroupBy(x => x.Section))
            {
                var h = section.AddParagraph(group.Key);
                h.Format.Font.Bold = true;
                h.Format.SpaceBefore = Unit.FromPoint(5);
                foreach (var (_, item) in group)
                {
                    var p = section.AddParagraph();
                    p.Format.LeftIndent = Unit.FromCentimeter(0.4);
                    p.AddFormattedText("• " + item.Title + ": ", TextFormat.Bold);
                    p.AddText(item.Detail);
                }
            }
        }
    }

    private static void DataSection(Document document, ExportDocument doc, List<Dictionary<string, object?>> rows)
    {
        var orientation = doc.Orientation == "landscape" ? Orientation.Landscape : Orientation.Portrait;
        var section = NewSection(document, doc, orientation, $"Report data · {doc.Rows.Count:N0} records");
        var pageWidthCm = (orientation == Orientation.Landscape ? 27.94 : 21.59) - 2.6;
        var totalPx = doc.Columns.Sum(c => c.Width);
        var table = section.AddTable();
        table.Borders.Bottom.Width = 0.25;
        table.Borders.Color = Color.FromRgb(229, 231, 235);
        foreach (var (_, width) in doc.Columns)
            table.AddColumn(Unit.FromCentimeter(pageWidthCm * width / totalPx));

        var headerRow = table.AddRow();
        headerRow.HeadingFormat = true; // repeats on every page
        headerRow.Shading.Color = Indigo;
        headerRow.Format.Font.Bold = true;
        headerRow.Format.Font.Color = Colors.White;
        headerRow.TopPadding = headerRow.BottomPadding = Unit.FromPoint(3);
        for (var i = 0; i < doc.Columns.Count; i++)
        {
            var (col, _) = doc.Columns[i];
            headerRow.Cells[i].AddParagraph(col.Header);
            if (ExportFormatting.IsNumeric(col)) headerRow.Cells[i].Format.Alignment = ParagraphAlignment.Right;
        }

        var stripe = Color.FromRgb(245, 247, 255);
        for (var r = 0; r < rows.Count; r++)
        {
            var row = table.AddRow();
            row.TopPadding = row.BottomPadding = Unit.FromPoint(2);
            if (r % 2 == 1) row.Shading.Color = stripe;
            for (var i = 0; i < doc.Columns.Count; i++)
            {
                var (col, _) = doc.Columns[i];
                row.Cells[i].AddParagraph(ExportFormatting.Display(col, rows[r].GetValueOrDefault(col.Key)));
                if (ExportFormatting.IsNumeric(col)) row.Cells[i].Format.Alignment = ParagraphAlignment.Right;
            }
        }
        if (rows.Count == 0)
        {
            var row = table.AddRow();
            row.Cells[0].MergeRight = doc.Columns.Count - 1;
            row.Cells[0].AddParagraph("No records match the current filters.");
        }
        if (doc.Rows.Count > rows.Count || doc.Truncated)
        {
            var note = section.AddParagraph($"Output limited to the first {rows.Count:N0} rows. Use Excel or CSV export for the full data set.");
            note.Format.SpaceBefore = Unit.FromPoint(6);
            note.Format.Font.Italic = true;
        }
    }

    private static string Truncate(string s, int max) => s.Length <= max ? s : s[..(max - 1)] + "…";
}
