using ReportingDashboard.Application.Reports;
using ReportingDashboard.Application.Services;

namespace ReportingDashboard.Application.Ai;

/// <summary>Structured plan produced by an AI provider from natural language. Always validated server-side before use.</summary>
public class AiQueryPlan
{
    public string? ReportId { get; set; }
    public List<FilterSpec> Filters { get; set; } = [];
    public List<SortSpec> Sort { get; set; } = [];
    public string? Search { get; set; }
    public AiAnalyticsSpec? Analytics { get; set; }
    public string Interpretation { get; set; } = "";
    public string Confidence { get; set; } = "medium";
    /// <summary>True when the plan refines the previous question's report view.</summary>
    public bool IsFollowUp { get; set; }
}

public class AiAnalyticsSpec
{
    /// <summary>groupBy | periodCompare | compareGroups</summary>
    public string Type { get; set; } = "";
    public string? GroupBy { get; set; }
    /// <summary>count | sum</summary>
    public string Metric { get; set; } = "count";
    public string? MetricField { get; set; }
    public int Top { get; set; } = 5;
    public string? DateField { get; set; }
    /// <summary>week | month | year</summary>
    public string Period { get; set; } = "month";
}

/// <summary>Everything a provider needs to translate a request: metadata, known lookup values and today's date.</summary>
public class AiCatalogContext
{
    public required DateTime Today { get; init; }
    public required IReadOnlyList<ReportMetadata> Reports { get; init; }
    /// <summary>reportId -> columnKey -> known values (business units, carriers, employees...).</summary>
    public required IReadOnlyDictionary<string, IReadOnlyDictionary<string, IReadOnlyList<string>>> Lookups { get; init; }
}

public interface IAiProvider
{
    /// <summary>"claude" or "demo".</summary>
    string Name { get; }
    /// <summary>True when backed by a real LLM.</summary>
    bool IsLive { get; }
    string? Model { get; }
    /// <param name="conversation">The current report view / previous answer, for follow-up questions.</param>
    Task<AiQueryPlan> PlanQueryAsync(string userText, AiCatalogContext context, AiConversationContext? conversation, CancellationToken ct);
    /// <summary>Optional narrative over pre-computed facts. Must not introduce new numbers. Returns null when not supported.</summary>
    Task<string?> SummarizeAsync(string reportName, IReadOnlyList<InsightItem> facts, int recordCount, CancellationToken ct);
}

/// <summary>Selects the configured provider; the demo provider is always available as a fallback.</summary>
public interface IAiProviderResolver
{
    IAiProvider Primary { get; }
    IAiProvider Demo { get; }
    AiStatusDto Status { get; }
}

public record AiStatusDto(string Mode, string Provider, string? Model, bool ApiKeyConfigured, string Message);

public class AiQueryRequest
{
    public string Text { get; set; } = "";
    /// <summary>ai | voice</summary>
    public string Source { get; set; } = "ai";
    public int PageSize { get; set; } = 25;
    /// <summary>Optional: force a report (e.g. when asking from a report page).</summary>
    public string? ReportId { get; set; }
    /// <summary>Current report view / previous answer, enabling follow-up questions ("only the Northeast ones").</summary>
    public AiConversationContext? Context { get; set; }
}

public class AiQueryResponse
{
    public required string Mode { get; init; }
    public required string Provider { get; init; }
    public string? Model { get; init; }
    public required string Text { get; init; }
    public required string Interpretation { get; init; }
    public string Confidence { get; init; } = "medium";
    public string? ReportId { get; init; }
    public string? ReportName { get; init; }
    public ReportQuery? Query { get; init; }
    public ReportSearchResult? Result { get; init; }
    public AnalyticsResult? Analytics { get; init; }
    public ReportAiAnalysis? Analysis { get; init; }
    /// <summary>query | analysis | followUp</summary>
    public string Intent { get; init; } = "query";
    public List<string> Warnings { get; init; } = [];
    public List<string> Suggestions { get; init; } = [];
}

public class AnalyticsResult
{
    public required string Type { get; init; }
    public required string Title { get; init; }
    public string? GroupByField { get; init; }
    public string? GroupByHeader { get; init; }
    public string Metric { get; init; } = "count";
    public string? MetricField { get; init; }
    public string? MetricHeader { get; init; }
    public List<AnalyticsPoint> Points { get; init; } = [];
    public string? Summary { get; init; }
}

public record AnalyticsPoint(string Label, int Count, decimal Total);

// ------------------------------------------------------------------ insights

public class InsightItem
{
    public required string Title { get; init; }
    public required string Detail { get; init; }
    /// <summary>info | success | warning | critical</summary>
    public string Severity { get; init; } = "info";
    public string? Metric { get; init; }
    public string Icon { get; init; } = "insights";
    /// <summary>Optional filter set the UI can apply to drill into this insight.</summary>
    public List<FilterSpec>? DrillDown { get; init; }
}

/// <summary>Structured AI analysis of a report view. Every number in it comes from server-side aggregates.</summary>
public class ReportAiAnalysis
{
    public required string ReportId { get; init; }
    public required string ReportName { get; init; }
    /// <summary>demo | live</summary>
    public required string Mode { get; init; }
    public required string Provider { get; init; }
    public string? Model { get; init; }
    public DateTime GeneratedAt { get; init; }
    public int BasedOnRecords { get; init; }
    public string FilterSummary { get; init; } = "";
    public required string ExecutiveSummary { get; init; }
    /// <summary>template | live</summary>
    public string SummarySource { get; init; } = "template";
    public List<InsightItem> KeyFindings { get; init; } = [];
    public List<InsightItem> Trends { get; init; } = [];
    public List<InsightItem> BusinessUnitComparison { get; init; } = [];
    public List<InsightItem> UnusualPatterns { get; init; } = [];
    public List<InsightItem> RiskIndicators { get; init; } = [];
    public List<InsightItem> Recommendations { get; init; } = [];
    public List<string> Warnings { get; init; } = [];
}

public class AnalysisRequest
{
    public string ReportId { get; set; } = "";
    public ReportQuery Query { get; set; } = new();
}

/// <summary>The report view the user is looking at, sent with follow-up questions.</summary>
public class AiConversationContext
{
    public string? ReportId { get; set; }
    public ReportQuery? Query { get; set; }
    public string? LastQuestion { get; set; }
}
