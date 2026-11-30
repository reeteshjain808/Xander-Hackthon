using System.Diagnostics;
using ReportingDashboard.Application.Ai;
using ReportingDashboard.Application.Common;
using ReportingDashboard.Application.Reports;
using ReportingDashboard.Domain.Entities;

namespace ReportingDashboard.Application.Services;

/// <summary>
/// Builds exports from the user's CURRENT report configuration: same filters, search and sort as the grid,
/// only the visible columns in the user's order, with the user's column widths.
/// </summary>
public class ExportService(IReportCatalog catalog, IReportService reports, IHistoryService history, IClock clock, IEnumerable<IExportWriter> writers,
    IReportAnalyticsService? analyticsService = null, IReportAiAnalysisService? analysisService = null) : IExportService
{
    public async Task<ExportFile> ExportAsync(string reportId, ExportRequest request, CancellationToken ct)
    {
        var meta = catalog.Get(reportId).Metadata;
        var format = (request.Format ?? "").Trim().ToLowerInvariant();
        var writer = writers.FirstOrDefault(w => w.Format == format)
                     ?? throw new ValidationException($"Unsupported export format '{request.Format}'. Supported: {string.Join(", ", ExportFormats.All)}.");

        var errors = new List<string>();
        var columns = new List<(ColumnDefinition, int)>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var requested = request.Columns.Count > 0
            ? request.Columns
            : meta.Columns.Where(c => c.DefaultVisible).Select(c => new ExportColumn { Key = c.Key, Width = c.DefaultWidth }).ToList();
        foreach (var c in requested)
        {
            var col = meta.Column(c.Key);
            if (col is null) { errors.Add($"Unknown column '{c.Key}'."); continue; }
            if (!seen.Add(col.Key)) continue;
            columns.Add((col, Math.Clamp(c.Width <= 0 ? col.DefaultWidth : c.Width, ColumnPreferenceService.MinWidth, ColumnPreferenceService.MaxWidth)));
        }
        if (errors.Count > 0) throw new ValidationException("The export request is invalid.", errors);
        if (columns.Count == 0) throw new ValidationException("Select at least one column to export.");
        var orientation = request.Orientation?.ToLowerInvariant() switch
        {
            "portrait" => "portrait",
            "landscape" => "landscape",
            _ => columns.Sum(c => c.Item2) > 900 || columns.Count > 6 ? "landscape" : "portrait",
        };

        var kind = string.Equals(request.Kind, "analytics", StringComparison.OrdinalIgnoreCase) ? "analytics" : "data";
        var sw = Stopwatch.StartNew();
        var data = await reports.GetAllRowsAsync(meta.Id, request.Query, ct);
        ReportAnalyticsResult? analytics = null;
        ReportAiAnalysis? analysis = null;
        if (analyticsService is not null && (kind == "analytics" || format is ExportFormats.Xlsx or ExportFormats.Json))
            analytics = await analyticsService.AnalyticsAsync(meta.Id, request.Query, ct);
        if (analytics is not null && analysisService is not null && kind == "analytics")
            analysis = await analysisService.FromAnalyticsAsync(analytics, ct);
        var document = new ExportDocument
        {
            Title = string.IsNullOrWhiteSpace(request.Title) ? meta.Name : request.Title.Trim()[..Math.Min(request.Title.Trim().Length, 120)],
            ReportName = meta.Name,
            GeneratedAt = clock.UtcNow,
            Columns = columns,
            Rows = data.Rows,
            FilterSummary = DescribeFilters(meta, request.Query),
            Orientation = orientation,
            Truncated = data.Total > data.Rows.Count,
            Kind = kind,
            Analytics = analytics,
            Analysis = analysis,
        };
        var file = writer.Write(document);
        sw.Stop();
        await history.RecordAsync(meta.Id, RunSources.Export, request.Query, data.Rows.Count, (int)sw.ElapsedMilliseconds, format, kind == "analytics" ? "Analytics export" : null, ct);
        return file;
    }

    public static string DescribeFilters(ReportMetadata meta, ReportQuery query)
    {
        var parts = new List<string>();
        if (!string.IsNullOrWhiteSpace(query.Search)) parts.Add($"Search: \"{query.Search}\"");
        foreach (var f in query.Filters)
        {
            var header = meta.Column(f.Field)?.Header ?? f.Field;
            var value = f.Operator switch
            {
                FilterOperators.Between => $"{f.Value} – {f.ValueTo}",
                FilterOperators.In => string.Join(", ", f.Values ?? []),
                FilterOperators.IsEmpty or FilterOperators.IsNotEmpty => "",
                _ => f.Value,
            };
            parts.Add($"{header} {OperatorLabel(f.Operator)} {value}".Trim());
        }
        if (query.Sort.Count > 0)
            parts.Add("Sorted by " + string.Join(", ", query.Sort.Select(s => $"{meta.Column(s.Field)?.Header ?? s.Field} {(s.Direction == "desc" ? "↓" : "↑")}")));
        return parts.Count == 0 ? "All records" : string.Join(" · ", parts);
    }

    private static string OperatorLabel(string op) => op switch
    {
        FilterOperators.Eq => "=", FilterOperators.Neq => "≠", FilterOperators.Contains => "contains", FilterOperators.StartsWith => "starts with",
        FilterOperators.EndsWith => "ends with", FilterOperators.In => "in", FilterOperators.Gt => ">", FilterOperators.Gte => "≥",
        FilterOperators.Lt => "<", FilterOperators.Lte => "≤", FilterOperators.Between => "between", FilterOperators.IsEmpty => "is empty",
        FilterOperators.IsNotEmpty => "is not empty", _ => op,
    };
}
