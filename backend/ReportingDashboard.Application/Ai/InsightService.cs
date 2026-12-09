using System.Globalization;
using Microsoft.Extensions.Logging;
using ReportingDashboard.Application.Common;
using ReportingDashboard.Application.Reports;
using ReportingDashboard.Application.Services;

namespace ReportingDashboard.Application.Ai;

public interface IReportAiAnalysisService
{
    Task<ReportAiAnalysis> GenerateAsync(string reportId, ReportQuery query, CancellationToken ct);
    /// <summary>Builds the analysis from analytics that were already computed (used by exports to avoid recomputing).</summary>
    Task<ReportAiAnalysis> FromAnalyticsAsync(ReportAnalyticsResult analytics, CancellationToken ct);
}

/// <summary>
/// AI Analysis for a report view: executive summary, key findings, trends, business-unit comparison, unusual patterns,
/// risk indicators and recommendations. Facts come only from <see cref="IReportAnalyticsService"/> aggregates; in live
/// mode Claude rewrites the executive summary from those facts and may not add numbers of its own.
/// </summary>
public class ReportAiAnalysisService(IReportAnalyticsService analytics, IClock clock, IAiProviderResolver ai, ILogger<ReportAiAnalysisService> logger) : IReportAiAnalysisService
{
    private static readonly CultureInfo Us = CultureInfo.GetCultureInfo("en-US");

    public async Task<ReportAiAnalysis> GenerateAsync(string reportId, ReportQuery query, CancellationToken ct) =>
        await FromAnalyticsAsync(await analytics.AnalyticsAsync(reportId, query, ct), ct);

    public async Task<ReportAiAnalysis> FromAnalyticsAsync(ReportAnalyticsResult a, CancellationToken ct)
    {
        var total = a.TotalRecords;
        var findings = new List<InsightItem>();
        var trends = new List<InsightItem>();
        var buComparison = new List<InsightItem>();
        var patterns = new List<InsightItem>();
        var risks = new List<InsightItem>();
        var recs = new List<InsightItem>();

        if (total == 0)
        {
            return new ReportAiAnalysis
            {
                ReportId = a.ReportId, ReportName = a.ReportName, Mode = "demo", Provider = "demo", GeneratedAt = clock.UtcNow, BasedOnRecords = 0,
                FilterSummary = a.FilterSummary, ExecutiveSummary = $"No {a.ReportName} records match the current filters, so there is nothing to analyse.",
                KeyFindings = [new InsightItem { Title = "No matching records", Detail = "Widen or clear the filters to analyse this report.", Icon = "search_off" }],
            };
        }

        // ---- key findings: the KPI values ----
        foreach (var k in a.Kpis)
            findings.Add(new InsightItem
            {
                Title = k.Label, Detail = KpiSentence(k, total), Metric = k.Display, Icon = k.Icon, DrillDown = k.DrillDown?.ToList(),
                Severity = k.Tone switch { "bad" => k.Value > 0 ? "warning" : "success", "good" => "success", "warn" => k.Value > 0 ? "warning" : "info", _ => "info" },
            });
        foreach (var c in a.Charts.Where(c => c.Type is "bar" or "hbar" or "donut" && c.SeriesNames.Count == 1 && c.Points.Count > 1 && c.DrillField != "businessUnit").Take(2))
        {
            var top = c.Points.OrderByDescending(p => p.Values[0]).First();
            var sum = c.Points.Sum(p => p.Values[0]);
            findings.Add(new InsightItem
            {
                Title = $"Largest group — {c.Title.ToLowerInvariant()}",
                Detail = $"{top.Label} accounts for {Fmt(top.Values[0], c.Format)} ({Pct(sum == 0 ? 0 : top.Values[0] * 100 / sum)}) of the {c.SeriesNames[0].ToLowerInvariant()} shown in this chart.",
                Metric = Fmt(top.Values[0], c.Format), Icon = "leaderboard", DrillDown = top.DrillDown?.ToList(),
            });
        }

        // ---- trends: monthly charts ----
        foreach (var c in a.Charts.Where(c => c.Type == "line" && c.Points.Count >= 3))
        {
            var v = c.Points.Select(p => p.Values[0]).ToList();
            var last = v[^1]; var prev = v[^2];
            var prior3 = v.Skip(Math.Max(0, v.Count - 4)).Take(3).ToList();
            var avg3 = prior3.Count == 0 ? 0 : prior3.Average();
            var change = prev == 0 ? (last == 0 ? 0 : 100) : (last - prev) * 100 / prev;
            var dir = Math.Abs(change) < 5 ? "flat" : change > 0 ? "up" : "down";
            var label = c.Format == "percent" ? "rate" : c.SeriesNames[0].ToLowerInvariant();
            trends.Add(new InsightItem
            {
                Title = c.Title,
                Detail = $"{c.Points[^1].Label}: {Fmt(last, c.Format)} {label} vs {Fmt(prev, c.Format)} in {c.Points[^2].Label} ({dir}{(dir == "flat" ? "" : " " + Pct(Math.Abs(change)))}); the 3-month average before that was {Fmt(Math.Round(avg3, 1), c.Format)}.",
                Metric = (change >= 0 ? "+" : "−") + Pct(Math.Abs(change)),
                Severity = Math.Abs(change) >= 30 ? "warning" : "info",
                Icon = change >= 0 ? "trending_up" : "trending_down",
                DrillDown = c.Points[^1].DrillDown?.ToList(),
            });
            // unusual monthly spikes
            var mean = v.Count > 0 ? v.Average() : 0;
            var peak = c.Points.OrderByDescending(p => p.Values[0]).First();
            if (mean > 0 && peak.Values[0] >= mean * 1.6m && peak.Values[0] >= 5)
                patterns.Add(new InsightItem
                {
                    Title = $"Spike in {c.Title.ToLowerInvariant()}",
                    Detail = $"{peak.Label} reached {Fmt(peak.Values[0], c.Format)}, {Pct((peak.Values[0] - mean) * 100 / mean)} above the 12-month average of {Fmt(Math.Round(mean, 1), c.Format)}.",
                    Severity = "warning", Icon = "show_chart", DrillDown = peak.DrillDown?.ToList(),
                });
        }

        // ---- business unit comparison ----
        var buChart = a.Charts.FirstOrDefault(c => c.DrillField == "businessUnit" && c.Points.Count > 1);
        if (buChart is not null)
        {
            if (buChart.SeriesNames.Count == 2)
            {
                // compliant vs non-compliant per BU -> compliance rate
                var rates = buChart.Points.Select(p => (p, rate: p.Values.Sum() == 0 ? 0 : p.Values[0] * 100 / p.Values.Sum())).OrderByDescending(x => x.rate).ToList();
                var best = rates.First(); var worst = rates.Last();
                buComparison.Add(new InsightItem { Title = "Highest compliance rate", Detail = $"{best.p.Label}: {Pct(best.rate)} of {best.p.Values.Sum():N0} vendors compliant.", Metric = Pct(best.rate), Severity = "success", Icon = "military_tech", DrillDown = best.p.DrillDown?.ToList() });
                buComparison.Add(new InsightItem { Title = "Lowest compliance rate", Detail = $"{worst.p.Label}: {Pct(worst.rate)} compliant ({worst.p.Values[1]:N0} non-compliant vendors).", Metric = Pct(worst.rate), Severity = worst.rate < 75 ? "warning" : "info", Icon = "south", DrillDown = worst.p.DrillDown?.ToList() });
                var spread = best.rate - worst.rate;
                if (spread >= 20)
                    patterns.Add(new InsightItem { Title = "Wide compliance gap between business units", Detail = $"Compliance rates differ by {Pct(spread)} between {best.p.Label} and {worst.p.Label}.", Severity = "warning", Icon = "compare_arrows" });
            }
            else
            {
                var ordered = buChart.Points.OrderByDescending(p => p.Values[0]).ToList();
                var sum = ordered.Sum(p => p.Values[0]);
                var avg = sum / ordered.Count;
                buComparison.Add(new InsightItem { Title = "Highest volume business unit", Detail = $"{ordered[0].Label} has {ordered[0].Values[0]:N0} ({Pct(sum == 0 ? 0 : ordered[0].Values[0] * 100 / sum)}) — {(avg == 0 ? 0 : ordered[0].Values[0] / avg):0.0}× the average of {avg:N1} per unit.", Metric = ordered[0].Values[0].ToString("N0", Us), Icon = "lan", DrillDown = ordered[0].DrillDown?.ToList() });
                buComparison.Add(new InsightItem { Title = "Lowest volume business unit", Detail = $"{ordered[^1].Label} has {ordered[^1].Values[0]:N0}.", Metric = ordered[^1].Values[0].ToString("N0", Us), Icon = "lan", DrillDown = ordered[^1].DrillDown?.ToList() });
                if (ordered.Count >= 3 && avg > 0 && ordered[0].Values[0] >= avg * 2 && ordered[0].Values[0] >= 5)
                    patterns.Add(new InsightItem { Title = "Concentration in one business unit", Detail = $"{ordered[0].Label} holds more than twice the average volume per business unit.", Severity = "warning", Icon = "hub", DrillDown = ordered[0].DrillDown?.ToList() });
            }
        }

        // ---- report-specific risk indicators & recommendations (thresholds are display heuristics, not business rules) ----
        decimal K(string key) => a.Kpis.FirstOrDefault(k => k.Key == key)?.Value ?? 0;
        IReadOnlyList<FilterSpec>? Drill(string key) => a.Kpis.FirstOrDefault(k => k.Key == key)?.DrillDown;
        void Risk(string title, string detail, string severity, string icon, IReadOnlyList<FilterSpec>? drill, string recommendation)
        {
            risks.Add(new InsightItem { Title = title, Detail = detail, Severity = severity, Icon = icon, DrillDown = drill?.ToList() });
            recs.Add(new InsightItem { Title = recommendation, Detail = detail, Severity = severity == "critical" ? "warning" : "info", Icon = "lightbulb", DrillDown = drill?.ToList() });
        }

        switch (a.ReportId)
        {
            case ReportCatalog.InsuranceDefault:
                if (K("major") > 0) Risk("Open major deficiencies in default", $"{K("major"):N0} default records are major deficiencies that are not waived.", "critical", "priority_high", Drill("major"), "Prioritise producer follow-up on open major deficiencies");
                if (K("aged") > 0) Risk("Long-running defaults", $"{K("aged"):N0} default records have been in default for 90 days or more.", "warning", "hourglass_bottom", Drill("aged"), "Escalate accounts in default for 90+ days");
                break;
            case ReportCatalog.ActiveAccounts:
                if (K("default") > 0) Risk("Accounts in default", $"{K("default"):N0} of {total:N0} accounts ({Pct(K("default") * 100 / total)}) are in default status.", K("default") * 100 / total >= 15 ? "warning" : "info", "report", Drill("default"), "Review accounts in default with their producers");
                break;
            case ReportCatalog.Compliance:
                if (K("pct") < 85) Risk("Compliance rate below 85%", $"Only {Pct(K("pct"))} of vendors in this view are compliant ({K("nonCompliant"):N0} non-compliant).", K("pct") < 70 ? "critical" : "warning", "gpp_bad", Drill("nonCompliant"), "Focus remediation on non-compliant vendors");
                if (K("expiring") > 0) Risk("Certificates expiring soon", $"{K("expiring"):N0} vendors have a certificate expiring within 30 days.", "warning", "event", Drill("expiring"), "Request renewal certificates before expiry");
                break;
            case ReportCatalog.VendorRisk:
                if (K("high") > 0) Risk("High-risk vendors", $"{K("high"):N0} of {total:N0} vendors are high risk ({Pct(total == 0 ? 0 : K("high") * 100 / total)}). A vendor is high risk when the risk class is High or Elevated, or a major deficiency is not waived.", K("highPct") >= 25 ? "critical" : "warning", "gpp_bad", Drill("high"), "Review high-risk vendors first and clear unwaived major deficiencies");
                risks.Add(new InsightItem { Title = "Low-risk vendors", Detail = $"{K("low"):N0} vendors are low risk: not high risk, and not clear enough to be risk-free.", Severity = "info", Icon = "gpp_maybe", Metric = K("low").ToString("N0", Us), DrillDown = Drill("low")?.ToList() });
                risks.Add(new InsightItem { Title = "Risk-free vendors", Detail = $"{K("free"):N0} vendors are risk-free: risk class Low and no outstanding deficiency.", Severity = "success", Icon = "verified_user", Metric = K("free").ToString("N0", Us), DrillDown = Drill("free")?.ToList() });
                break;
            case ReportCatalog.WaivedDeficiencies:
                if (K("expiring") > 0) Risk("Waivers expiring within 30 days", $"{K("expiring"):N0} waivers expire in the next 30 days; the deficiencies will become outstanding again.", "warning", "event", Drill("expiring"), "Review expiring waivers: renew, resolve or let lapse");
                if (K("expired") > 0) Risk("Expired waivers", $"{K("expired"):N0} waivers have already expired.", "info", "event_busy", Drill("expired"), "Confirm the deficiencies behind expired waivers were resolved");
                break;
        }
        if (risks.Count == 0)
            risks.Add(new InsightItem { Title = "No elevated risk indicators", Detail = "None of the monitored indicators are triggered for the current selection.", Severity = "success", Icon = "verified" });
        if (recs.Count == 0)
            recs.Add(new InsightItem { Title = "Keep monitoring", Detail = "No action items were triggered by the current data.", Icon = "lightbulb" });

        var summary = TemplateSummary(a, findings, risks, trends);
        var source = "template";
        var warnings = new List<string>();
        var provider = ai.Primary;
        if (provider.IsLive)
        {
            try
            {
                var facts = findings.Concat(trends).Concat(buComparison).Concat(patterns).Concat(risks).ToList();
                var live = await provider.SummarizeAsync(a.ReportName, facts, total, ct);
                if (!string.IsNullOrWhiteSpace(live)) { summary = live.Trim(); source = "live"; }
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                logger.LogWarning(ex, "Live AI summary failed; using the deterministic summary.");
                warnings.Add("Live AI was unavailable; showing the deterministic summary.");
            }
        }

        return new ReportAiAnalysis
        {
            ReportId = a.ReportId, ReportName = a.ReportName,
            Mode = source == "live" ? "live" : "demo", Provider = source == "live" ? provider.Name : "demo", Model = source == "live" ? provider.Model : null,
            GeneratedAt = clock.UtcNow, BasedOnRecords = total, FilterSummary = a.FilterSummary,
            ExecutiveSummary = summary, SummarySource = source,
            KeyFindings = findings, Trends = trends, BusinessUnitComparison = buComparison, UnusualPatterns = patterns,
            RiskIndicators = risks, Recommendations = recs, Warnings = warnings,
        };
    }

    private static string KpiSentence(KpiValueDto k, int total) => k.Format switch
    {
        "percent" => $"{k.Label}: {k.Display} of the {total:N0} records in view.",
        _ when k.Key == "total" => $"{k.Display} records match the current filters.",
        _ => $"{k.Label}: {k.Display}{(total > 0 && k.Format == "number" && k.Value <= total && k.Key != "outstanding" ? $" ({Pct(k.Value * 100 / total)} of {total:N0})" : "")}.",
    };

    private static string TemplateSummary(ReportAnalyticsResult a, List<InsightItem> findings, List<InsightItem> risks, List<InsightItem> trends)
    {
        var parts = new List<string> { $"{a.ReportName}: {a.TotalRecords:N0} records match the current view ({a.FilterSummary})." };
        var topRisk = risks.FirstOrDefault(r => r.Severity is "critical" or "warning");
        if (topRisk is not null) parts.Add(topRisk.Detail);
        var kpi = findings.Skip(1).FirstOrDefault(f => f.Severity is "warning");
        if (kpi is not null && kpi.Detail != topRisk?.Detail) parts.Add(kpi.Detail);
        if (trends.Count > 0) parts.Add(trends[0].Detail);
        return string.Join(" ", parts);
    }

    private static string Pct(decimal v) => v.ToString("0.#", Us) + "%";
    private static string Fmt(decimal v, string format) => format == "percent" ? Pct(v) : v.ToString("N0", Us);
}
