using System.Text;
using ClosedXML.Excel;
using Microsoft.Extensions.Logging.Abstractions;
using ReportingDashboard.Application.Ai;
using ReportingDashboard.Application.Reports;
using ReportingDashboard.Application.Services;
using ReportingDashboard.Infrastructure.Ai;
using ReportingDashboard.Infrastructure.Exports;
using Xunit;

namespace ReportingDashboard.Tests;

public class ExportTests(SeededDbFixture fixture) : IClassFixture<SeededDbFixture>
{
    private readonly SeededDb _s = fixture.Data;

    private ExportService Service()
    {
        var history = new HistoryService(_s.Db, new TestUser(), _s.Clock, _s.Catalog);
        var reports = new ReportService(_s.Db, _s.Catalog, _s.Clock, history, NullLogger<ReportService>.Instance);
        var analytics = new ReportAnalyticsService(_s.Db, _s.Catalog, _s.Clock);
        var resolver = new AiProviderResolver(Microsoft.Extensions.Options.Options.Create(new AiOptions()), null, new DemoAiProvider());
        var analysis = new ReportAiAnalysisService(analytics, _s.Clock, resolver, NullLogger<ReportAiAnalysisService>.Instance);
        IExportWriter[] writers = [new ExcelExportWriter(), new PdfExportWriter(), new CsvExportWriter(), new JsonExportWriter(), new HtmlExportWriter()];
        return new ExportService(_s.Catalog, reports, history, _s.Clock, writers, analytics, analysis);
    }

    private static ExportRequest Request(string format, string kind = "data") => new()
    {
        Format = format,
        Kind = kind,
        Query = new ReportQuery
        {
            Filters = [new FilterSpec { Field = "complianceStatus", Operator = "eq", Value = "Non-Compliant" }],
            Sort = [new SortSpec { Field = "outstandingDeficiencies", Direction = "desc" }],
            Page = 3, PageSize = 10, // export ignores paging: all matching rows
        },
        // custom order and widths, a non-default column included, default columns omitted
        Columns = [new() { Key = "riskClass", Width = 110 }, new() { Key = "vendorName", Width = 280 }, new() { Key = "outstandingDeficiencies", Width = 90 }, new() { Key = "vendorType", Width = 140 }],
        Title = "Non-compliant vendors",
    };

    private async Task<int> ExpectedRows()
    {
        var r = _s.Catalog.Get(ReportCatalog.Compliance);
        return await r.CountAsync(_s.Db, QueryValidator.ValidateOrThrow(r.Metadata, new ReportQuery { Filters = Request("csv").Query.Filters }, _s.Clock.Today), _s.Clock.Today, CancellationToken.None);
    }

    [Fact]
    public async Task Excel_data_export_uses_selected_columns_order_widths_filters_and_sort_and_adds_summary_sheets()
    {
        var file = await Service().ExportAsync(ReportCatalog.Compliance, Request("xlsx"), CancellationToken.None);
        using var wb = new XLWorkbook(new MemoryStream(file.Content));
        Assert.Equal(["Report Data", "Summary", "Analytics"], wb.Worksheets.Select(w => w.Name));
        var ws = wb.Worksheet("Report Data");
        const int header = 4;
        Assert.Equal(["Risk Class", "Vendor Name", "Outstanding Deficiencies", "Vendor Type"], Enumerable.Range(1, 4).Select(c => ws.Cell(header, c).GetString()));
        Assert.True(ws.Cell(header, 5).IsEmpty());
        Assert.Equal(280 / 7.0, ws.Column(2).Width, 1);
        var expected = await ExpectedRows();
        Assert.Equal(expected, ws.LastRowUsed()!.RowNumber() - header);
        var counts = Enumerable.Range(header + 1, expected).Select(r => ws.Cell(r, 3).GetValue<int>()).ToList();
        Assert.Equal(counts.OrderByDescending(x => x), counts);
        Assert.NotNull(ws.AutoFilter);
        Assert.Contains("Compliance Status = Non-Compliant", wb.Worksheet("Summary").Cell(6, 2).GetString());
    }

    [Fact]
    public async Task Excel_analytics_export_contains_summary_analytics_ai_and_data_sheets()
    {
        var file = await Service().ExportAsync(ReportCatalog.Compliance, Request("xlsx", "analytics"), CancellationToken.None);
        Assert.Contains("_Analytics_", file.FileName);
        using var wb = new XLWorkbook(new MemoryStream(file.Content));
        Assert.Equal(["Summary", "Analytics", "AI Observations", "Report Data"], wb.Worksheets.Select(w => w.Name));
        var analytics = wb.Worksheet("Analytics");
        Assert.Contains(analytics.CellsUsed(), c => c.GetString() == "Compliance distribution");
        Assert.Contains(wb.Worksheet("AI Observations").CellsUsed(), c => c.GetString() == "Risk indicators");
    }

    [Fact]
    public async Task Csv_export_escapes_values_and_matches_filtered_rows()
    {
        var file = await Service().ExportAsync(ReportCatalog.Compliance, Request("csv"), CancellationToken.None);
        var lines = Encoding.UTF8.GetString(file.Content).TrimStart('﻿').Split("\r\n", StringSplitOptions.RemoveEmptyEntries);
        Assert.Equal("Risk Class,Vendor Name,Outstanding Deficiencies,Vendor Type", lines[0]);
        Assert.Equal(await ExpectedRows() + 1, lines.Length);
    }

    [Fact]
    public async Task Csv_analytics_export_has_kpis_then_data()
    {
        var text = Encoding.UTF8.GetString((await Service().ExportAsync(ReportCatalog.Compliance, Request("csv", "analytics"), CancellationToken.None)).Content);
        Assert.Contains("KPI,Value", text);
        Assert.Contains("Non-compliant vendors,", text);
        Assert.Contains("Report data", text);
        Assert.Contains("Risk Class,Vendor Name,Outstanding Deficiencies,Vendor Type", text);
    }

    [Theory]
    [InlineData("plain", "plain")]
    [InlineData("a,b", "\"a,b\"")]
    [InlineData("say \"hi\"", "\"say \"\"hi\"\"\"")]
    [InlineData("line1\nline2", "\"line1\nline2\"")]
    public void Csv_escaping(string input, string expected) => Assert.Equal(expected, CsvExportWriter.Escape(input));

    [Fact]
    public void Csv_neutralises_formula_injection_in_text_columns()
    {
        var meta = _s.Catalog.Get(ReportCatalog.Compliance).Metadata;
        var doc = new ExportDocument
        {
            Title = "t", ReportName = "r", GeneratedAt = DateTime.UtcNow, FilterSummary = "", Orientation = "portrait",
            Columns = [(meta.Column("vendorName")!, 100), (meta.Column("outstandingDeficiencies")!, 100)],
            Rows = [new Dictionary<string, object?> { ["vendorName"] = "=HYPERLINK(\"http://evil\")", ["outstandingDeficiencies"] = 3 }],
        };
        Assert.Contains("\"'=HYPERLINK", Encoding.UTF8.GetString(new CsvExportWriter().Write(doc).Content));
    }

    [Theory]
    [InlineData("data")]
    [InlineData("analytics")]
    public async Task Pdf_export_is_a_valid_multi_page_document(string kind)
    {
        var request = Request("pdf", kind);
        request.Query.Filters.Clear(); // all vendors -> several pages
        var file = await Service().ExportAsync(ReportCatalog.Compliance, request, CancellationToken.None);
        Assert.Equal("%PDF", Encoding.ASCII.GetString(file.Content, 0, 4));
        var pages = System.Text.RegularExpressions.Regex.Matches(Encoding.Latin1.GetString(file.Content), @"/Type\s*/Page[^s]").Count;
        Assert.True(pages >= 2, $"expected a multi-page document, got {pages}");
    }

    [Fact]
    public async Task Html_print_export_repeats_headers_and_includes_analytics_when_requested()
    {
        var request = Request("html", "analytics");
        request.Orientation = "landscape";
        var html = Encoding.UTF8.GetString((await Service().ExportAsync(ReportCatalog.Compliance, request, CancellationToken.None)).Content);
        Assert.Contains("thead{display:table-header-group}", html);
        Assert.Contains("size:letter landscape", html);
        Assert.Contains("Key metrics", html);
        Assert.Contains("AI observations", html);
        Assert.Contains("<th class=\"\">Vendor Name</th>", html);
    }

    [Fact]
    public async Task Unknown_columns_and_formats_are_rejected()
    {
        var svc = Service();
        var bad = Request("xlsx");
        bad.Columns.Add(new ExportColumn { Key = "ssn", Width = 100 });
        await Assert.ThrowsAsync<ReportingDashboard.Application.Common.ValidationException>(() => svc.ExportAsync(ReportCatalog.Compliance, bad, CancellationToken.None));
        await Assert.ThrowsAsync<ReportingDashboard.Application.Common.ValidationException>(() => svc.ExportAsync(ReportCatalog.Compliance, Request("exe"), CancellationToken.None));
    }
}
