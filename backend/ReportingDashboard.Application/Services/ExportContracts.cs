using ReportingDashboard.Application.Ai;
using ReportingDashboard.Application.Reports;

namespace ReportingDashboard.Application.Services;

public static class ExportFormats
{
    public const string Xlsx = "xlsx", Pdf = "pdf", Csv = "csv", Json = "json", Html = "html";
    public static readonly string[] All = [Xlsx, Pdf, Csv, Json, Html];
}

public class ExportColumn
{
    public string Key { get; set; } = "";
    /// <summary>Column width in CSS pixels as shown in the grid.</summary>
    public int Width { get; set; }
}

/// <summary>Export request: the grid's current query (filters/search/sort) plus the user's visible columns in display order with widths.</summary>
public class ExportRequest
{
    public string Format { get; set; } = ExportFormats.Xlsx;
    public ReportQuery Query { get; set; } = new();
    public List<ExportColumn> Columns { get; set; } = [];
    public string? Title { get; set; }
    /// <summary>data = report rows (Excel also adds Summary and Analytics sheets); analytics = KPIs, charts and AI observations, followed by the data.</summary>
    public string Kind { get; set; } = "data";
    /// <summary>pdf only: auto | portrait | landscape</summary>
    public string Orientation { get; set; } = "auto";
}

public sealed class ExportFile
{
    public required byte[] Content { get; init; }
    public required string ContentType { get; init; }
    public required string FileName { get; init; }
    public int RowCount { get; init; }
}

/// <summary>Resolved export document: everything a writer needs, independent of format.</summary>
public sealed class ExportDocument
{
    public required string Title { get; init; }
    public required string ReportName { get; init; }
    public required DateTime GeneratedAt { get; init; }
    public required IReadOnlyList<(ColumnDefinition Column, int Width)> Columns { get; init; }
    public required IReadOnlyList<Dictionary<string, object?>> Rows { get; init; }
    public required string FilterSummary { get; init; }
    public required string Orientation { get; init; }
    public bool Truncated { get; init; }
    /// <summary>data | analytics</summary>
    public string Kind { get; init; } = "data";
    public ReportAnalyticsResult? Analytics { get; init; }
    public ReportAiAnalysis? Analysis { get; init; }
}

public interface IExportWriter
{
    string Format { get; }
    ExportFile Write(ExportDocument document);
}

public interface IExportService
{
    Task<ExportFile> ExportAsync(string reportId, ExportRequest request, CancellationToken ct);
}
