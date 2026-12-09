using Microsoft.EntityFrameworkCore;
using ReportingDashboard.Application.Common;
using ReportingDashboard.Application.Reports;
using ReportingDashboard.Application.Services;
using ReportingDashboard.Domain.Entities;

namespace ReportingDashboard.Application.Ai;

/// <summary>One suggested question. Kind: "predefined" (curated), "data" (built from current report data) or "recent" (the user's own).</summary>
public class AiSuggestionDto
{
    public required string Text { get; init; }
    public string? ReportId { get; init; }
    public string? ReportName { get; init; }
    public required string Kind { get; init; }
    /// <summary>Why a data suggestion was offered, e.g. "Construction Services has the most default records (32)".</summary>
    public string? Reason { get; init; }
}

public class AiSuggestionGroupDto
{
    public required string ReportId { get; init; }
    public required string ReportName { get; init; }
    public required string Icon { get; init; }
    public required IReadOnlyList<AiSuggestionDto> Suggestions { get; init; }
}

public class AiSuggestionsResponse
{
    public required IReadOnlyList<AiSuggestionGroupDto> Predefined { get; init; }
    public required IReadOnlyList<AiSuggestionDto> Data { get; init; }
    public required IReadOnlyList<AiSuggestionDto> Recent { get; init; }
}

public interface IAiSuggestionService
{
    Task<AiSuggestionsResponse> GetAsync(string? reportId, CancellationToken ct);
}

/// <summary>
/// Suggested questions for the AI search. Curated questions cover the four reports; data suggestions are built from the
/// current report aggregates (top business units, categories, statuses). Every data suggestion is checked before it is
/// offered: the query parser must map it to the intended report with a filter, and that filter must match at least one
/// record — so nothing is suggested that the data cannot answer. No AI call and no SQL text is involved.
/// </summary>
public class AiSuggestionService(
    IAppDbContext db,
    IReportCatalog catalog,
    ICurrentUser user,
    IAiAssistantService assistant,
    IReportAnalyticsService analytics) : IAiSuggestionService
{
    public static readonly IReadOnlyList<(string ReportId, string Icon, string[] Questions)> Curated =
    [
        ("insurance-default", "report", [
            "Show all insurance default records",
            "Which business units have the most insurance defaults?",
            "Show monthly insurance default trends",
            "Which insurance types have the highest number of defaults?",
        ]),
        ("active-accounts", "how_to_reg", [
            "Show all active accounts",
            "Which business units have the most active accounts?",
            "Show the latest account activation trends",
            "Summarize active accounts by business unit",
        ]),
        ("compliance", "verified", [
            "Show compliant and non-compliant vendors",
            "Which vendors have outstanding deficiencies?",
            "Show compliance percentages by business unit",
            "Find certificates expiring within the next 30 days",
        ]),
        ("vendor-risk", "shield", [
            "Show high risk vendors",
            "Show low risk vendors",
            "Show risk-free vendors",
            "Analyze vendor risk",
        ]),
        ("waived-deficiencies", "verified_user", [
            "Show all waived deficiencies",
            "Which business units have the most waived deficiencies?",
            "Show waived deficiency trends by month",
            "Summarize waived deficiencies by category",
        ]),
    ];

    public async Task<AiSuggestionsResponse> GetAsync(string? reportId, CancellationToken ct)
    {
        if (reportId is not null && catalog.Find(reportId) is null) throw new ValidationException($"Unknown report '{reportId}'.");
        var name = (string id) => catalog.Find(id)?.Metadata.Name ?? id;

        var predefined = Curated
            .Where(c => reportId is null || c.ReportId == reportId)
            .Select(c => new AiSuggestionGroupDto
            {
                ReportId = c.ReportId, ReportName = name(c.ReportId), Icon = c.Icon,
                Suggestions = c.Questions.Select(q => new AiSuggestionDto { Text = q, ReportId = c.ReportId, ReportName = name(c.ReportId), Kind = "predefined" }).ToList(),
            }).ToList();

        var ctx = await assistant.BuildContextAsync(ct);
        var data = new List<AiSuggestionDto>();
        foreach (var c in Curated.Where(c => reportId is null || c.ReportId == reportId))
        {
            var candidates = await CandidatesAsync(c.ReportId, ct);
            var perReport = 0;
            foreach (var (text, reason) in candidates)
            {
                if (perReport >= (reportId is null ? 1 : 3)) break;
                if (!await AnswerableAsync(text, c.ReportId, ctx, ct)) continue;
                data.Add(new AiSuggestionDto { Text = text, ReportId = c.ReportId, ReportName = name(c.ReportId), Kind = "data", Reason = reason });
                perReport++;
            }
        }

        var recentQuestions = await db.ReportRuns.AsNoTracking()
            .Where(r => r.UserName == user.UserName && (r.Source == RunSources.Ai || r.Source == RunSources.Voice) && r.NaturalLanguageQuery != null && r.NaturalLanguageQuery != "" && r.RecordCount > 0)
            .Where(r => reportId == null || r.ReportId == reportId)
            .OrderByDescending(r => r.RunAt)
            .Select(r => new { r.NaturalLanguageQuery, r.ReportId })
            .Take(40)
            .ToListAsync(ct);
        var recent = recentQuestions
            .GroupBy(r => r.NaturalLanguageQuery!.Trim(), StringComparer.OrdinalIgnoreCase)
            .Select(g => g.First())
            .Take(4)
            .Select(r => new AiSuggestionDto { Text = r.NaturalLanguageQuery!.Trim(), ReportId = r.ReportId, ReportName = name(r.ReportId), Kind = "recent" })
            .ToList();

        return new AiSuggestionsResponse { Predefined = predefined, Data = data, Recent = recent };
    }

    /// <summary>Candidate questions built from the report's current aggregates, best first.</summary>
    private async Task<List<(string Text, string Reason)>> CandidatesAsync(string reportId, CancellationToken ct)
    {
        var a = await analytics.AnalyticsAsync(reportId, new ReportQuery(), ct);
        (string Label, decimal Value)? Top(string key, bool lowest = false)
        {
            var pts = a.Charts.FirstOrDefault(ch => ch.Key == key)?.Points.Where(p => p.Values.Count > 0 && !string.IsNullOrWhiteSpace(p.Label) && p.Label != "Other").ToList();
            if (pts is null || pts.Count == 0) return null;
            var p = lowest ? pts.MinBy(x => x.Values[0])! : pts.MaxBy(x => x.Values[0])!;
            return p.Values[0] > 0 || lowest ? (p.Label, p.Values[0]) : null;
        }
        var list = new List<(string, string)>();
        switch (reportId)
        {
            case "insurance-default":
                if (Top("byBu") is { } bu) list.Add(($"Show insurance defaults in {bu.Label}", $"{bu.Label} has the most default records ({bu.Value:0})"));
                if (Top("byType") is { } ty) list.Add(($"Show {ty.Label} insurance defaults", $"{ty.Label} is the most common insurance type in default ({ty.Value:0})"));
                break;
            case "active-accounts":
                if (Top("byBu") is { } abu) list.Add(($"Show active accounts in {abu.Label}", $"{abu.Label} has the most accounts ({abu.Value:0})"));
                if (Top("byBu") is { } ibu) list.Add(($"Show inactive accounts in {ibu.Label}", $"Review account status in {ibu.Label}"));
                break;
            case "compliance":
                if (Top("byBu", lowest: true) is { } low) list.Add(($"Find non-compliant vendors in {low.Label}", $"{low.Label} has the lowest compliance rate ({low.Value:0.#}%)"));
                if (Top("byCategory") is { } cat) list.Add(($"Show vendors with {cat.Label} deficiencies", $"{cat.Label} is the most common outstanding deficiency ({cat.Value:0})"));
                break;
            case "vendor-risk":
                if (Top("byType") is { } risk)
                {
                    var phrase = risk.Label switch
                    {
                        "High" => "Show high risk vendors",
                        "Low" => "Show low risk vendors",
                        "Risk-free" => "Show risk-free vendors",
                        _ => $"Show {risk.Label} risk vendors",
                    };
                    list.Add((phrase, $"{risk.Label} is the largest risk type ({risk.Value:0} vendors)"));
                }
                if (Top("byBu") is { } rbu) list.Add(($"Show vendor risk in {rbu.Label}", $"{rbu.Label} has the most vendors in this risk view ({rbu.Value:0})"));
                break;
            case "waived-deficiencies":
                if (Top("byBu") is { } wbu) list.Add(($"Show waived deficiencies in {wbu.Label}", $"{wbu.Label} has the most waivers ({wbu.Value:0})"));
                if (Top("byCategory") is { } wc) list.Add(($"Show waived deficiencies in the {wc.Label} category", $"{wc.Label} is the most waived category ({wc.Value:0})"));
                break;
        }
        return list;
    }

    /// <summary>The parser must map the question to the report with at least one filter, and the filtered view must have rows.</summary>
    private async Task<bool> AnswerableAsync(string text, string reportId, AiCatalogContext ctx, CancellationToken ct)
    {
        var plan = DemoQueryParser.Parse(text, ctx);
        if (!string.Equals(plan.ReportId, reportId, StringComparison.OrdinalIgnoreCase) || plan.Filters.Count == 0) return false;
        try
        {
            var summary = await analytics.SummaryAsync(reportId, new ReportQuery { Filters = plan.Filters, Search = plan.Search }, ct);
            return summary.TotalRecords > 0;
        }
        catch (ValidationException)
        {
            return false;
        }
    }
}
