using Microsoft.Extensions.Logging;
using ReportingDashboard.Application.Common;
using ReportingDashboard.Application.Reports;
using ReportingDashboard.Application.Services;
using ReportingDashboard.Domain.Entities;

namespace ReportingDashboard.Application.Ai;

public interface IAiAssistantService
{
    Task<AiQueryResponse> QueryAsync(AiQueryRequest request, CancellationToken ct);
    Task<AiCatalogContext> BuildContextAsync(CancellationToken ct);
}

/// <summary>Caches distinct lookup values (business units, carriers, employees) used to ground AI translation.</summary>
public interface ILookupCache
{
    Task<IReadOnlyDictionary<string, IReadOnlyDictionary<string, IReadOnlyList<string>>>> GetAsync(IAppDbContext db, CancellationToken ct);
    void Invalidate();
}

public class LookupCache(IReportCatalog catalog, IClock clock) : ILookupCache
{
    private readonly SemaphoreSlim _lock = new(1, 1);
    private IReadOnlyDictionary<string, IReadOnlyDictionary<string, IReadOnlyList<string>>>? _cached;
    private DateTime _expires;


    public async Task<IReadOnlyDictionary<string, IReadOnlyDictionary<string, IReadOnlyList<string>>>> GetAsync(IAppDbContext db, CancellationToken ct)
    {
        if (_cached is not null && clock.UtcNow < _expires) return _cached;
        await _lock.WaitAsync(ct);
        try
        {
            if (_cached is not null && clock.UtcNow < _expires) return _cached;
            var result = new Dictionary<string, IReadOnlyDictionary<string, IReadOnlyList<string>>>();
            foreach (var r in catalog.All)
            {
                var cols = new Dictionary<string, IReadOnlyList<string>>();
                foreach (var col in r.Metadata.Columns.Where(c => c.Lookup))
                {
                    var groups = await r.GroupAsync(db, new ValidatedQuery(), clock.Today, col.Key, null, 50, ct);
                    cols[col.Key] = groups.Select(g => g.Key).Where(k => k != "(blank)").OrderBy(k => k).ToList();
                }
                result[r.Metadata.Id] = cols;
            }
            _cached = result;
            _expires = clock.UtcNow.AddMinutes(5);
            return result;
        }
        finally { _lock.Release(); }
    }

    public void Invalidate() => _cached = null;
}

/// <summary>
/// Orchestrates natural-language report requests:
/// text → provider plan → server-side validation → safe query execution → analytics → data-grounded insights.
/// </summary>
public class AiAssistantService(
    IAppDbContext db,
    IReportCatalog catalog,
    IClock clock,
    IAiProviderResolver providers,
    ILookupCache lookups,
    IReportService reports,
    IReportAiAnalysisService analysis,
    ILogger<AiAssistantService> logger) : IAiAssistantService
{
    public const int MaxTextLength = 500;

    public async Task<AiCatalogContext> BuildContextAsync(CancellationToken ct) => new()
    {
        Today = clock.Today,
        Reports = catalog.All.Select(r => r.Metadata).ToList(),
        Lookups = await lookups.GetAsync(db, ct),
    };

    public async Task<AiQueryResponse> QueryAsync(AiQueryRequest request, CancellationToken ct)
    {
        var text = (request.Text ?? "").Trim();
        if (text.Length == 0) throw new ValidationException("Please enter a question.");
        if (text.Length > MaxTextLength) throw new ValidationException($"Questions are limited to {MaxTextLength} characters.");
        if (request.ReportId is not null && catalog.Find(request.ReportId) is null) throw new ValidationException($"Unknown report '{request.ReportId}'.");
        var source = request.Source == RunSources.Voice ? RunSources.Voice : RunSources.Ai;
        var pageSize = Math.Clamp(request.PageSize <= 0 ? 25 : request.PageSize, 1, 200);

        var context = await BuildContextAsync(ct);
        var warnings = new List<string>();
        var provider = providers.Primary;
        AiQueryPlan plan;
        try
        {
            plan = await provider.PlanQueryAsync(text, context, request.Context, ct);
            if (request.ReportId is not null && !string.Equals(plan.ReportId, request.ReportId, StringComparison.OrdinalIgnoreCase) && provider.IsLive)
                plan.ReportId ??= request.ReportId;
        }
        catch (Exception ex) when (ex is not OperationCanceledException && provider.IsLive)
        {
            logger.LogWarning(ex, "Live AI provider failed; falling back to demo parser.");
            warnings.Add("The live AI provider was unavailable, so the built-in demo parser interpreted this request.");
            provider = providers.Demo;
            plan = await provider.PlanQueryAsync(text, context, request.Context, ct);
        }
        if (!provider.IsLive && request.ReportId is not null && plan.ReportId is null)
            plan = DemoQueryParser.Parse(text, context, request.ReportId);

        // "Summarize the currently opened report" -> AI analysis of the user's current view.
        var ctxReport = request.Context?.ReportId is { } cr ? catalog.Find(cr) : null;
        if (DemoQueryParser.IsAnalysisRequest(text) && (ctxReport is not null || plan.ReportId is not null))
        {
            var target = ctxReport is not null && (plan.ReportId is null || plan.ReportId == ctxReport.Metadata.Id || DemoQueryParser.RefersToCurrent(text)) ? ctxReport : catalog.Find(plan.ReportId!)!;
            var viewQuery = target == ctxReport && request.Context?.Query is { } cq ? cq : new ReportQuery { Filters = plan.Filters, Sort = plan.Sort, Search = plan.Search };
            var (validQuery, qWarnings) = Sanitize(target.Metadata, viewQuery);
            warnings.AddRange(qWarnings);
            validQuery.PageSize = pageSize;
            var res = await reports.SearchAsync(target.Metadata.Id, validQuery, source, text, ct);
            var an = await analysis.GenerateAsync(target.Metadata.Id, validQuery, ct);
            return new AiQueryResponse
            {
                Mode = provider.IsLive ? "live" : "demo", Provider = provider.Name, Model = provider.Model, Text = text,
                Interpretation = $"AI analysis of the {target.Metadata.Name} ({an.FilterSummary}).", Confidence = "high", Intent = "analysis",
                ReportId = target.Metadata.Id, ReportName = target.Metadata.Name, Query = validQuery, Result = res, Analysis = an,
                Warnings = warnings.Concat(an.Warnings).Distinct().ToList(), Suggestions = target.Metadata.SampleQuestions.ToList(),
            };
        }

        var mode = provider.IsLive ? "live" : "demo";
        var report = plan.ReportId is null ? null : catalog.Find(plan.ReportId);
        if (report is null)
        {
            return new AiQueryResponse
            {
                Mode = mode, Provider = provider.Name, Model = provider.Model, Text = text,
                Interpretation = string.IsNullOrWhiteSpace(plan.Interpretation) ? "I couldn't match that request to a report." : plan.Interpretation,
                Confidence = "low", Warnings = warnings,
                Suggestions = catalog.All.SelectMany(r => r.Metadata.SampleQuestions.Take(1)).ToList(),
            };
        }

        // ---- server-side validation of everything the AI produced ----
        var meta = report.Metadata;
        var (query, sanitizeWarnings) = Sanitize(meta, new ReportQuery { Filters = plan.Filters, Sort = plan.Sort, Search = plan.Search });
        warnings.AddRange(sanitizeWarnings);
        query.PageSize = pageSize;
        var result = await reports.SearchAsync(meta.Id, query, source, text, ct);

        AnalyticsResult? analytics = null;
        if (plan.Analytics is { } a)
        {
            try { analytics = await RunAnalyticsAsync(report, query, a, ct); }
            catch (ValidationException vex) { warnings.Add($"Ignored analytics request: {vex.Message}"); }
        }

        var analysisResult = await analysis.GenerateAsync(meta.Id, query, ct);
        var interpretation = provider.IsLive
            ? (string.IsNullOrWhiteSpace(plan.Interpretation) ? DemoQueryParser.Describe(meta, plan) : plan.Interpretation)
            : plan.Interpretation;

        return new AiQueryResponse
        {
            Mode = mode,
            Provider = provider.Name,
            Model = provider.Model,
            Text = text,
            Interpretation = interpretation,
            Confidence = plan.Confidence,
            ReportId = meta.Id,
            ReportName = meta.Name,
            Query = query,
            Result = result,
            Analytics = analytics,
            Analysis = analysisResult,
            Intent = plan.IsFollowUp ? "followUp" : "query",
            Warnings = warnings.Concat(analysisResult.Warnings).Distinct().ToList(),
            Suggestions = meta.SampleQuestions.ToList(),
        };
    }

    /// <summary>Validates AI-produced filters/sort/search individually; invalid parts are dropped with a warning.</summary>
    private (ReportQuery Query, List<string> Warnings) Sanitize(ReportMetadata meta, ReportQuery input)
    {
        var warnings = new List<string>();
        var filters = new List<FilterSpec>();
        foreach (var f in input.Filters.Take(QueryLimits.MaxFilters))
        {
            var (vf, err) = QueryValidator.ValidateFilter(meta, f, clock.Today);
            if (vf is null) { warnings.Add($"Ignored an invalid filter: {err}"); continue; }
            filters.Add(new FilterSpec { Field = vf.Column.Key, Operator = vf.Operator, Value = f.Value, ValueTo = f.ValueTo, Values = f.Values });
        }
        var sort = new List<SortSpec>();
        foreach (var s in input.Sort.Take(3))
        {
            var col = meta.Column(s.Field);
            if (col is null || !col.Sortable) { warnings.Add($"Ignored an invalid sort field '{s.Field}'."); continue; }
            sort.Add(new SortSpec { Field = col.Key, Direction = s.Direction?.ToLowerInvariant() == "desc" ? "desc" : "asc" });
        }
        var search = string.IsNullOrWhiteSpace(input.Search) ? null : input.Search.Trim();
        if (search?.Length > QueryLimits.MaxSearchLength) search = search[..QueryLimits.MaxSearchLength];
        return (new ReportQuery { Search = search, Filters = filters, Sort = sort, Page = 1, PageSize = 25 }, warnings);
    }

    private async Task<AnalyticsResult?> RunAnalyticsAsync(IReportDefinition report, ReportQuery query, AiAnalyticsSpec spec, CancellationToken ct)
    {
        var meta = report.Metadata;
        var validated = QueryValidator.ValidateOrThrow(meta, query, clock.Today);
        var metricCol = spec.Metric == "sum" && spec.MetricField is not null ? meta.Column(spec.MetricField) : null;
        if (spec.Metric == "sum" && metricCol is null) throw new ValidationException($"Unknown metric field '{spec.MetricField}'.");

        if (spec.Type == "groupBy")
        {
            var groupCol = meta.Column(spec.GroupBy ?? "") ?? throw new ValidationException($"Unknown group field '{spec.GroupBy}'.");
            if (!groupCol.Groupable) throw new ValidationException($"Field '{groupCol.Key}' cannot be grouped.");
            var groups = await report.GroupAsync(db, validated, clock.Today, groupCol.Key, metricCol?.Key, spec.Top, ct);
            var title = $"Top {groups.Count} {(groupCol.Header.EndsWith("y") ? groupCol.Header[..^1] + "ies" : groupCol.Header + "s")} by {(metricCol is null ? "record count" : metricCol.Header)}";
            var first = groups.FirstOrDefault();
            return new AnalyticsResult
            {
                Type = "groupBy", Title = title, GroupByField = groupCol.Key, GroupByHeader = groupCol.Header,
                Metric = metricCol is null ? "count" : "sum", MetricField = metricCol?.Key, MetricHeader = metricCol?.Header,
                Points = groups.Select(g => new AnalyticsPoint(g.Key, g.Count, g.Total)).ToList(),
                Summary = first is null ? "No data for this ranking." :
                    metricCol is null ? $"{first.Key} ranks first with {first.Count:N0} records."
                                      : $"{first.Key} ranks first with {(metricCol.Type == ColumnType.Currency ? first.Total.ToString("C0", System.Globalization.CultureInfo.GetCultureInfo("en-US")) : first.Total.ToString("N0"))} ({first.Count:N0} records).",
            };
        }

        if (spec.Type == "compareGroups")
        {
            var groupCol = meta.Column(spec.GroupBy ?? "businessUnit") ?? throw new ValidationException($"Unknown group field '{spec.GroupBy}'.");
            if (!groupCol.Groupable) throw new ValidationException($"Field '{groupCol.Key}' cannot be grouped.");
            var all = await report.GroupAsync(db, validated, clock.Today, groupCol.Key, null, 50, ct);
            var statusCol = meta.StatusColumn is { } sc ? meta.Column(sc) : null;
            var positive = statusCol?.Options?.FirstOrDefault();
            if (meta.Id == ReportCatalog.Compliance && positive is not null)
            {
                var vq = QueryValidator.ValidateOrThrow(meta, new ReportQuery { Search = query.Search, Filters = query.Filters.Append(new FilterSpec { Field = statusCol!.Key, Operator = "eq", Value = positive }).ToList() }, clock.Today);
                var pos = await report.GroupAsync(db, vq, clock.Today, groupCol.Key, null, 50, ct);
                var points = all.Select(g => new AnalyticsPoint(g.Key, g.Count, g.Count == 0 ? 0 : Math.Round((pos.FirstOrDefault(p => p.Key == g.Key)?.Count ?? 0) * 100m / g.Count, 1)))
                    .OrderByDescending(p => p.Total).ToList();
                return new AnalyticsResult
                {
                    Type = "groupBy", Title = $"{positive} rate by {groupCol.Header.ToLowerInvariant()}", GroupByField = groupCol.Key, GroupByHeader = groupCol.Header,
                    Metric = "sum", MetricHeader = $"% {positive.ToLowerInvariant()}", Points = points,
                    Summary = points.Count == 0 ? "No data." : $"{points[0].Label} has the highest rate ({points[0].Total}%); {points[^1].Label} the lowest ({points[^1].Total}%).",
                };
            }
            return new AnalyticsResult
            {
                Type = "groupBy", Title = $"{meta.Name} by {groupCol.Header.ToLowerInvariant()}", GroupByField = groupCol.Key, GroupByHeader = groupCol.Header,
                Points = all.Select(g => new AnalyticsPoint(g.Key, g.Count, g.Total)).ToList(),
                Summary = all.Count == 0 ? "No data." : $"{all[0].Key} has the most records ({all[0].Count:N0}).",
            };
        }

        if (spec.Type == "periodCompare")
        {
            var dateCol = meta.Column(spec.DateField ?? meta.PrimaryDateColumn);
            if (dateCol is null || dateCol.Type != ColumnType.Date) throw new ValidationException($"Field '{spec.DateField}' is not a date field.");
            var period = spec.Period is "week" or "year" ? spec.Period : "month";
            var (curFrom, curTo, prevFrom, prevTo, curLabel, prevLabel) = period switch
            {
                "week" => ("today-6", "today", "today-13", "today-7", "Last 7 days", "Previous 7 days"),
                "year" => ("startOfYear", "endOfYear", "startOfLastYear", "endOfLastYear", "This year", "Last year"),
                _ => ("startOfMonth", "endOfMonth", "startOfLastMonth", "endOfLastMonth", "This month", "Last month"),
            };
            // The comparison windows replace any date filter on the same column.
            var baseFilters = query.Filters.Where(f => !string.Equals(f.Field, dateCol.Key, StringComparison.OrdinalIgnoreCase)).ToList();
            async Task<AnalyticsPoint> Window(string label, string from, string to)
            {
                var fs = baseFilters.Append(new FilterSpec { Field = dateCol.Key, Operator = FilterOperators.Between, Value = from, ValueTo = to }).ToList();
                var vq = QueryValidator.ValidateOrThrow(meta, new ReportQuery { Search = query.Search, Filters = fs }, clock.Today);
                var count = await report.CountAsync(db, vq, clock.Today, ct);
                var total = metricCol is null ? 0 : await report.SumAsync(db, vq, clock.Today, metricCol.Key, ct);
                return new AnalyticsPoint(label, count, total);
            }
            var prev = await Window(prevLabel, prevFrom, prevTo);
            var cur = await Window(curLabel, curFrom, curTo);
            string Change(decimal c, decimal p) => p == 0 ? (c == 0 ? "no change" : "new activity") : $"{(c >= p ? "up" : "down")} {Math.Abs((c - p) * 100 / p):0.#}%";
            var summary = $"{cur.Label}: {cur.Count:N0} records vs {prev.Count:N0} ({Change(cur.Count, prev.Count)})";
            if (metricCol is not null) summary += $"; {metricCol.Header}: {cur.Total:C0} vs {prev.Total:C0} ({Change(cur.Total, prev.Total)})";
            return new AnalyticsResult
            {
                Type = "periodCompare", Title = $"{meta.Name}: {cur.Label.ToLowerInvariant()} vs {prev.Label.ToLowerInvariant()} ({dateCol.Header})",
                Metric = metricCol is null ? "count" : "sum", MetricField = metricCol?.Key, MetricHeader = metricCol?.Header,
                Points = [prev, cur], Summary = summary + ".",
            };
        }
        throw new ValidationException($"Unsupported analytics type '{spec.Type}'.");
    }
}

/// <summary>Deterministic provider used when no API key is configured. Clearly reported as demo mode.</summary>
public class DemoAiProvider : IAiProvider
{
    public string Name => "demo";
    public bool IsLive => false;
    public string? Model => null;
    public Task<AiQueryPlan> PlanQueryAsync(string userText, AiCatalogContext context, AiConversationContext? conversation, CancellationToken ct) =>
        Task.FromResult(DemoQueryParser.Parse(userText, context, null, conversation));
    public Task<string?> SummarizeAsync(string reportName, IReadOnlyList<InsightItem> facts, int recordCount, CancellationToken ct) =>
        Task.FromResult<string?>(null);
}
