using System.ComponentModel.DataAnnotations;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using ReportingDashboard.Application.Ai;
using ReportingDashboard.Application.Common;
using ReportingDashboard.Application.Reports;
using ReportingDashboard.Application.Services;
using ReportingDashboard.Domain.Entities;

namespace ReportingDashboard.API.Controllers;

[ApiController]
[Produces("application/json")]
public abstract class ApiControllerBase : ControllerBase
{
    protected ActionResult<ApiResponse<T>> OkResponse<T>(T data, string? message = null)
    {
        var response = ApiResponse<T>.Ok(data, message);
        response.TraceId = HttpContext.TraceIdentifier;
        return Ok(response);
    }
}

/// <summary>Dashboard overview: KPIs, usage statistics, recent activity, charts and AI recommendations.</summary>
[Route("api/dashboard")]
public class DashboardController(IDashboardService dashboard) : ApiControllerBase
{
    [HttpGet("summary")]
    public async Task<ActionResult<ApiResponse<DashboardSummaryDto>>> Summary(CancellationToken ct) => OkResponse(await dashboard.GetSummaryAsync(ct));
}

/// <summary>Report catalog, metadata, server-side search and exports.</summary>
[Route("api/reports")]
public class ReportsController(IReportService reports, IExportService exports, IReportAnalyticsService analytics, IReportAiAnalysisService analysis) : ApiControllerBase
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    /// <summary>Parses the optional <c>q</c> query-string parameter (JSON ReportQuery) used by the GET analytics endpoints.</summary>
    private static ReportQuery ParseQuery(string? q)
    {
        if (string.IsNullOrWhiteSpace(q)) return new ReportQuery();
        if (q.Length > 8000) throw new ReportingDashboard.Application.Common.ValidationException("The query parameter is too long.");
        try { return JsonSerializer.Deserialize<ReportQuery>(q, Json) ?? new ReportQuery(); }
        catch (JsonException) { throw new ReportingDashboard.Application.Common.ValidationException("The 'q' parameter must be a JSON report query."); }
    }

    /// <summary>KPI summary for the report view. <paramref name="q"/> = JSON ReportQuery (search + filters).</summary>
    [HttpGet("{reportId}/summary")]
    public async Task<ActionResult<ApiResponse<ReportSummaryResult>>> Summary(string reportId, [FromQuery] string? q, CancellationToken ct) =>
        OkResponse(await analytics.SummaryAsync(reportId, ParseQuery(q), ct));

    /// <summary>KPIs and chart data for the report view (every point carries the drill-down filter it represents).</summary>
    [HttpGet("{reportId}/analytics")]
    public async Task<ActionResult<ApiResponse<ReportAnalyticsResult>>> Analytics(string reportId, [FromQuery] string? q, CancellationToken ct) =>
        OkResponse(await analytics.AnalyticsAsync(reportId, ParseQuery(q), ct));

    /// <summary>Same as GET analytics, with the query in the body.</summary>
    [HttpPost("{reportId}/analytics")]
    public async Task<ActionResult<ApiResponse<ReportAnalyticsResult>>> AnalyticsPost(string reportId, [FromBody] ReportQuery query, CancellationToken ct) =>
        OkResponse(await analytics.AnalyticsAsync(reportId, query, ct));

    /// <summary>AI analysis of the report view: executive summary, findings, trends, BU comparison, unusual patterns, risks and recommendations.</summary>
    [HttpPost("{reportId}/ai-analysis")]
    [EnableRateLimiting("ai")]
    public async Task<ActionResult<ApiResponse<ReportAiAnalysis>>> AiAnalysis(string reportId, [FromBody] ReportQuery query, CancellationToken ct) =>
        OkResponse(await analysis.GenerateAsync(reportId, query, ct));

    /// <summary>Lists the available reports with record counts and usage.</summary>
    [HttpGet]
    public async Task<ActionResult<ApiResponse<IReadOnlyList<ReportSummaryDto>>>> List(CancellationToken ct) => OkResponse(await reports.GetReportsAsync(ct));

    /// <summary>Report metadata: columns, types, operators, default layout.</summary>
    [HttpGet("{reportId}")]
    public ActionResult<ApiResponse<ReportMetadata>> Get(string reportId) => OkResponse(reports.GetMetadata(reportId));

    /// <summary>Server-side filtered, sorted and paginated search.</summary>
    [HttpPost("{reportId}/search")]
    public async Task<ActionResult<ApiResponse<ReportSearchResult>>> Search(string reportId, [FromBody] ReportQuery query, [FromQuery] string? source, CancellationToken ct)
    {
        var src = source is RunSources.Saved ? RunSources.Saved : RunSources.Grid;
        return OkResponse(await reports.SearchAsync(reportId, query, src, null, ct));
    }

    /// <summary>
    /// Exports the report using the caller's current filters, sort, search, visible columns, column order and widths.
    /// Formats: xlsx, pdf, csv, json, html (print). Kind: data (rows) or analytics (KPIs, charts, AI observations + rows).
    /// </summary>
    [HttpPost("{reportId}/export")]
    [Produces("application/octet-stream", "application/json")]
    [ProducesResponseType(typeof(FileContentResult), StatusCodes.Status200OK)]
    public async Task<IActionResult> Export(string reportId, [FromBody] ExportRequest request, CancellationToken ct)
    {
        var file = await exports.ExportAsync(reportId, request, ct);
        Response.Headers["X-Export-Rows"] = file.RowCount.ToString();
        return File(file.Content, file.ContentType, file.FileName);
    }
}

/// <summary>Filterable fields, allowed operators and lookup values for a report.</summary>
[Route("api/filters")]
public class FiltersController(IReportService reports) : ApiControllerBase
{
    [HttpGet("{reportId}")]
    public async Task<ActionResult<ApiResponse<ReportFiltersDto>>> Get(string reportId, CancellationToken ct) => OkResponse(await reports.GetFiltersAsync(reportId, ct));
}

/// <summary>Per-user column layouts (visibility, order, widths).</summary>
[Route("api/columns")]
public class ColumnsController(IColumnPreferenceService prefs) : ApiControllerBase
{
    [HttpGet("{reportId}")]
    public async Task<ActionResult<ApiResponse<ColumnPreferencesDto>>> Get(string reportId, CancellationToken ct) => OkResponse(await prefs.GetAsync(reportId, ct));

    [HttpGet("{reportId}/default")]
    public ActionResult<ApiResponse<ColumnPreferencesDto>> Default(string reportId) => OkResponse(prefs.Default(reportId));

    [HttpPost("preferences")]
    public async Task<ActionResult<ApiResponse<ColumnPreferencesDto>>> Save([FromBody] SaveColumnPreferencesRequest request, CancellationToken ct) =>
        OkResponse(await prefs.SaveAsync(request, ct), "Column preferences saved.");

    [HttpDelete("{reportId}")]
    public async Task<ActionResult<ApiResponse<ColumnPreferencesDto>>> Reset(string reportId, CancellationToken ct) =>
        OkResponse(await prefs.ResetAsync(reportId, ct), "Column layout reset to default.");
}

/// <summary>Per-user theme settings (active theme and custom themes), validated and stored server-side for the signed-in user.</summary>
[Route("api/preferences")]
public class PreferencesController(IThemePreferenceService themes, IDashboardChartService charts) : ApiControllerBase
{
    /// <summary>Which charts the dashboard shows. The same for every user.</summary>
    [HttpGet("dashboard-charts")]
    public async Task<ActionResult<ApiResponse<DashboardChartsDto>>> GetDashboardCharts(CancellationToken ct) => OkResponse(await charts.GetAsync(ct));

    /// <summary>Changes the dashboard charts for every user. Administrators only.</summary>
    [HttpPut("dashboard-charts")]
    [Authorize(Roles = "Administrator")]
    public async Task<ActionResult<ApiResponse<DashboardChartsDto>>> SaveDashboardCharts([FromBody] DashboardChartsDto request, CancellationToken ct) =>
        OkResponse(await charts.SaveAsync(request, ct), "Dashboard charts saved.");

    [HttpGet("theme")]
    public async Task<ActionResult<ApiResponse<ThemePreferencesDto>>> GetTheme(CancellationToken ct) => OkResponse(await themes.GetAsync(ct));

    [HttpPut("theme")]
    public async Task<ActionResult<ApiResponse<ThemePreferencesDto>>> SaveTheme([FromBody] ThemePreferencesDto request, CancellationToken ct) =>
        OkResponse(await themes.SaveAsync(request, ct), "Theme settings saved.");
}

/// <summary>Natural-language report assistant and data-grounded insights.</summary>
[Route("api/ai")]
public class AiController(IAiAssistantService assistant, IReportAiAnalysisService analysis, IAiProviderResolver providers, IAiSuggestionService suggestions) : ApiControllerBase
{
    /// <summary>Suggested questions: curated ones per report, ones built from current report data (each checked to be answerable) and the user's recent questions.</summary>
    [HttpGet("suggestions")]
    public async Task<ActionResult<ApiResponse<AiSuggestionsResponse>>> Suggestions([FromQuery] string? reportId, CancellationToken ct) =>
        OkResponse(await suggestions.GetAsync(string.IsNullOrWhiteSpace(reportId) ? null : reportId, ct));

    /// <summary>Translates a question into a validated report query, runs it, and returns rows, analytics and insights.</summary>
    [HttpPost("query")]
    [EnableRateLimiting("ai")]
    public async Task<ActionResult<ApiResponse<AiQueryResponse>>> Query([FromBody] AiQueryRequest request, CancellationToken ct) =>
        OkResponse(await assistant.QueryAsync(request, ct));

    /// <summary>Insights computed from the data matching the given report query.</summary>
    [HttpPost("insights")]
    [EnableRateLimiting("ai")]
    public async Task<ActionResult<ApiResponse<ReportAiAnalysis>>> Insights([FromBody] AnalysisRequest request, CancellationToken ct) =>
        OkResponse(await analysis.GenerateAsync(request.ReportId, request.Query, ct));

    /// <summary>Whether live AI (Claude) or demo mode is active. Never returns the API key.</summary>
    [HttpGet("status")]
    public ActionResult<ApiResponse<AiStatusDto>> Status() => OkResponse(providers.Status);
}

[Route("api/saved-reports")]
public class SavedReportsController(ISavedReportService saved) : ApiControllerBase
{
    [HttpGet]
    public async Task<ActionResult<ApiResponse<IReadOnlyList<SavedReportDto>>>> List(CancellationToken ct) => OkResponse(await saved.ListAsync(ct));

    [HttpGet("{id:int}")]
    public async Task<ActionResult<ApiResponse<SavedReportDto>>> Get(int id, CancellationToken ct) => OkResponse(await saved.GetAsync(id, ct));

    [HttpPost]
    public async Task<ActionResult<ApiResponse<SavedReportDto>>> Create([FromBody] SaveReportRequest request, CancellationToken ct) =>
        OkResponse(await saved.CreateAsync(request, ct), "Report saved.");

    [HttpPut("{id:int}")]
    public async Task<ActionResult<ApiResponse<SavedReportDto>>> Update(int id, [FromBody] SaveReportRequest request, CancellationToken ct) =>
        OkResponse(await saved.UpdateAsync(id, request, ct), "Saved report updated.");

    [HttpDelete("{id:int}")]
    public async Task<ActionResult<ApiResponse<bool>>> Delete(int id, CancellationToken ct)
    {
        await saved.DeleteAsync(id, ct);
        return OkResponse(true, "Saved report deleted.");
    }

    [HttpPost("{id:int}/run")]
    public async Task<ActionResult<ApiResponse<SavedReportDto>>> MarkRun(int id, CancellationToken ct) => OkResponse(await saved.MarkRunAsync(id, ct));
}

[Route("api/history")]
public class HistoryController(IHistoryService history) : ApiControllerBase
{
    [HttpGet]
    public async Task<ActionResult<ApiResponse<PagedList<ReportRunDto>>>> Get([FromQuery] string? reportId, [FromQuery] string? source,
        [FromQuery, Range(1, int.MaxValue)] int page = 1, [FromQuery, Range(1, 200)] int pageSize = 25, CancellationToken ct = default) =>
        OkResponse(await history.GetHistoryAsync(reportId, source, page, pageSize, ct));

    [HttpDelete]
    public async Task<ActionResult<ApiResponse<int>>> Clear(CancellationToken ct) => OkResponse(await history.ClearAsync(ct), "Your report history was cleared.");
}

/// <summary>Demo administration.</summary>
[Route("api/admin")]
public class AdminController(IDemoDataSeeder seeder, ReportingDashboard.Infrastructure.Auth.DemoCredentialsBootstrapper credentials, ILogger<AdminController> logger) : ApiControllerBase
{
    /// <summary>Drops and re-creates all demo data (including preferences, saved reports and history) from the deterministic seed. Administrators only.</summary>
    [HttpPost("demo-data/reset")]
    [Authorize(Roles = "Administrator")]
    [EnableRateLimiting("admin")]
    public async Task<ActionResult<ApiResponse<bool>>> ResetDemoData(CancellationToken ct)
    {
        logger.LogWarning("Demo data reset requested");
        await seeder.SeedAsync(reset: true, ct);
        await credentials.EnsureAsync(ct);
        return OkResponse(true, "Demo data has been reset.");
    }
}
