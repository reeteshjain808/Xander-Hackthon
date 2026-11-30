using System.Globalization;
using Microsoft.EntityFrameworkCore;
using ReportingDashboard.Application.Common;
using ReportingDashboard.Application.Reports;
using ReportingDashboard.Domain.Entities;

namespace ReportingDashboard.Application.Services;

public record KpiValueDto(string Key, string Label, string Icon, decimal Value, string Display, string Format, string Tone, string? Description, IReadOnlyList<FilterSpec>? DrillDown);
public record ChartPointDto(string Label, IReadOnlyList<decimal> Values, IReadOnlyList<FilterSpec>? DrillDown);
public record ChartDto(string Key, string Title, string Type, IReadOnlyList<string> SeriesNames, IReadOnlyList<ChartPointDto> Points, string Format, string? Description, string? DrillField);

public class ReportSummaryResult
{
    public required string ReportId { get; init; }
    public required string ReportName { get; init; }
    public required int TotalRecords { get; init; }
    public required IReadOnlyList<KpiValueDto> Kpis { get; init; }
    public required string FilterSummary { get; init; }
    public string? SourceRule { get; init; }
    public DateTime GeneratedAt { get; init; }
    public bool IsDemoData { get; init; } = true;
}

public class ReportAnalyticsResult : ReportSummaryResult
{
    public required IReadOnlyList<ChartDto> Charts { get; init; }
}

public interface IReportAnalyticsService
{
    Task<ReportSummaryResult> SummaryAsync(string reportId, ReportQuery query, CancellationToken ct);
    Task<ReportAnalyticsResult> AnalyticsAsync(string reportId, ReportQuery query, CancellationToken ct);
}

/// <summary>
/// Report overview analytics. Every KPI and chart is an aggregate over the rows that match the caller's current
/// query (search + filters), so the overview, the grid, the AI analysis and exports always agree.
/// </summary>
public class ReportAnalyticsService(IAppDbContext db, IReportCatalog catalog, IClock clock) : IReportAnalyticsService
{
    private static readonly CultureInfo Us = CultureInfo.GetCultureInfo("en-US");

    public async Task<ReportSummaryResult> SummaryAsync(string reportId, ReportQuery query, CancellationToken ct)
    {
        var report = catalog.Get(reportId);
        var (baseQuery, total, kpis) = await KpisAsync(report, query, ct);
        _ = baseQuery;
        return new ReportSummaryResult
        {
            ReportId = report.Metadata.Id, ReportName = report.Metadata.Name, TotalRecords = total, Kpis = kpis,
            FilterSummary = ExportService.DescribeFilters(report.Metadata, query), SourceRule = report.Metadata.SourceRule, GeneratedAt = clock.UtcNow,
        };
    }

    public async Task<ReportAnalyticsResult> AnalyticsAsync(string reportId, ReportQuery query, CancellationToken ct)
    {
        var report = catalog.Get(reportId);
        var (baseQuery, total, kpis) = await KpisAsync(report, query, ct);
        var charts = new List<ChartDto>();
        foreach (var chart in report.Metadata.Charts)
            charts.Add(await ChartAsync(report, chart, query, baseQuery, ct));
        return new ReportAnalyticsResult
        {
            ReportId = report.Metadata.Id, ReportName = report.Metadata.Name, TotalRecords = total, Kpis = kpis, Charts = charts,
            FilterSummary = ExportService.DescribeFilters(report.Metadata, query), SourceRule = report.Metadata.SourceRule, GeneratedAt = clock.UtcNow,
        };
    }

    private ValidatedQuery With(IReportDefinition report, ReportQuery raw, IEnumerable<FilterSpec> extra) =>
        QueryValidator.ValidateOrThrow(report.Metadata, new ReportQuery { Search = raw.Search, Filters = raw.Filters.Concat(extra).ToList() }, clock.Today);

    private async Task<(ValidatedQuery, int, List<KpiValueDto>)> KpisAsync(IReportDefinition report, ReportQuery query, CancellationToken ct)
    {
        var today = clock.Today;
        var baseQuery = With(report, query, []);
        var total = await report.CountAsync(db, baseQuery, today, ct);
        var kpis = new List<KpiValueDto>();
        foreach (var k in report.Metadata.Kpis)
        {
            decimal value = k.Kind switch
            {
                KpiKind.Count => k.Filters.Count == 0 ? total : await report.CountAsync(db, With(report, query, k.Filters), today, ct),
                KpiKind.Sum => await report.SumAsync(db, With(report, query, k.Filters), today, k.Column!, ct),
                KpiKind.DistinctCount => await report.DistinctCountAsync(db, With(report, query, k.Filters), today, k.Column!, ct),
                KpiKind.Percent => total == 0 ? 0 : Math.Round(await report.CountAsync(db, With(report, query, k.Filters), today, ct) * 100m / total, 1),
                _ => 0,
            };
            var display = k.Format switch
            {
                "percent" => value.ToString("0.#", Us) + "%",
                "currency" => value.ToString("C0", Us),
                _ => value.ToString("N0", Us),
            };
            kpis.Add(new KpiValueDto(k.Key, k.Label, k.Icon, value, display, k.Format, k.Tone, k.Description, k.Filters.Count > 0 ? k.Filters : null));
        }
        return (baseQuery, total, kpis);
    }

    private async Task<ChartDto> ChartAsync(IReportDefinition report, ChartDefinition chart, ReportQuery raw, ValidatedQuery baseQuery, CancellationToken ct)
    {
        var meta = report.Metadata;
        var today = clock.Today;
        switch (chart.Kind)
        {
            case ChartKind.Group:
            {
                var groups = await report.GroupAsync(db, baseQuery, today, chart.Column!, chart.MetricColumn, chart.Top, ct);
                var points = groups.Select(g => new ChartPointDto(g.Key, [chart.MetricColumn is null ? g.Count : g.Total],
                    g.Key == "(blank)" ? null : [new FilterSpec { Field = chart.Column!, Operator = FilterOperators.Eq, Value = g.Key }])).ToList();
                return new ChartDto(chart.Key, chart.Title, chart.Type, [chart.MetricLabel], points, "number", chart.Description, chart.Column);
            }
            case ChartKind.Monthly:
            {
                var points = new List<ChartPointDto>();
                var start = new DateTime(today.Year, today.Month, 1).AddMonths(-(chart.Months - 1));
                for (var i = 0; i < chart.Months; i++)
                {
                    var from = start.AddMonths(i);
                    var to = from.AddMonths(1).AddDays(-1);
                    var drill = new FilterSpec { Field = chart.Column!, Operator = FilterOperators.Between, Value = from.ToString("yyyy-MM-dd"), ValueTo = to.ToString("yyyy-MM-dd") };
                    var count = await report.CountAsync(db, With(report, raw, [drill]), today, ct);
                    points.Add(new ChartPointDto(from.ToString("MMM yy", CultureInfo.InvariantCulture), [count], [drill]));
                }
                return new ChartDto(chart.Key, chart.Title, chart.Type, [chart.MetricLabel], points, "number", chart.Description, chart.Column);
            }
            default:
                return await CustomChartAsync(report, chart, raw, baseQuery, ct);
        }
    }

    /// <summary>Compliance-specific charts that need related tables (status history, deficiency categories).</summary>
    private async Task<ChartDto> CustomChartAsync(IReportDefinition report, ChartDefinition chart, ReportQuery raw, ValidatedQuery baseQuery, CancellationToken ct)
    {
        var today = clock.Today;
        if (report.Metadata.Id != ReportCatalog.Compliance) throw new InvalidOperationException($"No custom chart '{chart.Key}' for {report.Metadata.Id}.");
        switch (chart.Key)
        {
            case "byBu":
            {
                var compliant = await report.GroupAsync(db, With(report, raw, [new FilterSpec { Field = "complianceStatus", Operator = "eq", Value = ComplianceLabels.Compliant }]), today, "businessUnit", null, 50, ct);
                var non = await report.GroupAsync(db, With(report, raw, [new FilterSpec { Field = "complianceStatus", Operator = "eq", Value = ComplianceLabels.NonCompliant }]), today, "businessUnit", null, 50, ct);
                var labels = compliant.Select(g => g.Key).Union(non.Select(g => g.Key))
                    .OrderByDescending(l => (compliant.FirstOrDefault(g => g.Key == l)?.Count ?? 0) + (non.FirstOrDefault(g => g.Key == l)?.Count ?? 0)).ToList();
                var points = labels.Select(l => new ChartPointDto(l,
                    [compliant.FirstOrDefault(g => g.Key == l)?.Count ?? 0, non.FirstOrDefault(g => g.Key == l)?.Count ?? 0],
                    [new FilterSpec { Field = "businessUnit", Operator = "eq", Value = l }])).ToList();
                return new ChartDto(chart.Key, chart.Title, chart.Type, [ComplianceLabels.Compliant, ComplianceLabels.NonCompliant], points, "number", chart.Description, "businessUnit");
            }
            case "monthly":
            {
                var ids = report.FilteredIds(db, baseQuery, today);
                var start = new DateTime(today.Year, today.Month, 1).AddMonths(-11);
                var rows = await db.StatusHistory.Where(h => h.Date >= start && ids.Contains(h.InsuredId))
                    .GroupBy(h => h.Date)
                    .Select(g => new { Date = g.Key, Total = g.Count(), Compliant = g.Count(x => x.IsCompliant) })
                    .ToListAsync(ct);
                var points = new List<ChartPointDto>();
                for (var i = 0; i < 12; i++)
                {
                    var month = start.AddMonths(i);
                    var r = rows.FirstOrDefault(x => x.Date.Year == month.Year && x.Date.Month == month.Month);
                    var pct = r is null || r.Total == 0 ? 0 : Math.Round(r.Compliant * 100m / r.Total, 1);
                    points.Add(new ChartPointDto(month.ToString("MMM yy", CultureInfo.InvariantCulture), [pct], null));
                }
                return new ChartDto(chart.Key, chart.Title, chart.Type, [chart.MetricLabel], points, "percent", chart.Description, null);
            }
            case "byCategory":
            {
                var ids = report.FilteredIds(db, baseQuery, today);
                var groups = await db.Deficiencies
                    .Where(d => ids.Contains(d.InsuredId) && !d.Waivers.Any(w => w.EffectiveDate <= today && w.ExpirationDate >= today))
                    .GroupBy(d => d.DeficiencyMaster!.Category)
                    .Select(g => new { Category = g.Key, Count = g.Count() })
                    .OrderByDescending(g => g.Count).ToListAsync(ct);
                var points = groups.Select(g => new ChartPointDto(g.Category, [g.Count],
                    [new FilterSpec { Field = "deficiencyCategories", Operator = FilterOperators.Contains, Value = g.Category }])).ToList();
                return new ChartDto(chart.Key, chart.Title, chart.Type, ["Outstanding deficiencies"], points, "number", chart.Description, "deficiencyCategories");
            }
        }
        throw new InvalidOperationException($"Unknown custom chart '{chart.Key}'.");
    }
}
