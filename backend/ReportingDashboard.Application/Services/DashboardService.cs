using System.Globalization;
using Microsoft.EntityFrameworkCore;
using ReportingDashboard.Application.Common;
using ReportingDashboard.Application.Reports;
using ReportingDashboard.Domain.Entities;

namespace ReportingDashboard.Application.Services;

/// <summary>A clickable dashboard card: navigates to <see cref="ReportId"/> with <see cref="Filters"/> applied.</summary>
public record DashboardCardDto(string Key, string Label, int Value, string Display, string Icon, string Tone, string ReportId, IReadOnlyList<FilterSpec> Filters, string? Hint);
public record TrendSeriesDto(string Name, string ReportId, IReadOnlyList<decimal> Values, string Format);
public record BusinessUnitStatDto(string BusinessUnit, string MasterBusinessUnit, int Defaults, int ActiveAccounts, int CompliantVendors, int NonCompliantVendors, int WaivedDeficiencies, decimal ComplianceRate, int HighRisk, int LowRisk, int RiskFree);
public record ReportUsageDto(string ReportId, string ReportName, int Runs);
public record ActivityDto(long Id, string Icon, string Title, string Detail, DateTime At, string ReportId, string Source);
public record RecommendationDto(string Title, string Detail, string Severity, string Icon, string ReportId, ReportQuery Query, int Count);

public class DashboardSummaryDto
{
    public required IReadOnlyList<DashboardCardDto> Cards { get; init; }
    public required IReadOnlyList<string> TrendLabels { get; init; }
    /// <summary>First day of each trend month (yyyy-MM-dd), for drill-down.</summary>
    public required IReadOnlyList<string> TrendMonths { get; init; }
    public required IReadOnlyList<TrendSeriesDto> MonthlyTrends { get; init; }
    public required IReadOnlyList<BusinessUnitStatDto> BusinessUnits { get; init; }
    public required IReadOnlyList<ReportRunDto> RecentlyAccessed { get; init; }
    public required IReadOnlyList<ReportRunDto> RecentlyGenerated { get; init; }
    public required IReadOnlyList<ReportUsageDto> UsageByReport { get; init; }
    public required IReadOnlyList<ActivityDto> RecentActivity { get; init; }
    public required IReadOnlyList<RecommendationDto> Recommendations { get; init; }
    public int SavedReports { get; init; }
    public int RunsLast30Days { get; init; }
    public DateTime GeneratedAt { get; init; }
    public bool IsDemoData { get; init; } = true;
}

public interface IDashboardService
{
    Task<DashboardSummaryDto> GetSummaryAsync(CancellationToken ct);
}

public class DashboardService(IAppDbContext db, IReportCatalog catalog, IClock clock, ICurrentUser user) : IDashboardService
{
    private static readonly CultureInfo Us = CultureInfo.GetCultureInfo("en-US");
    private static FilterSpec F(string field, string op, string? value = null, string? to = null, List<string>? values = null) => new() { Field = field, Operator = op, Value = value, ValueTo = to, Values = values };
    private static readonly List<string> ActiveStatuses = [AccountStatusCodes.ActiveLabel, AccountStatusCodes.DefaultLabel, AccountStatusCodes.ReferralLabel, AccountStatusCodes.PendingLabel];

    private Task<int> Count(string reportId, params FilterSpec[] filters)
    {
        var r = catalog.Get(reportId);
        return r.CountAsync(db, QueryValidator.ValidateOrThrow(r.Metadata, new ReportQuery { Filters = filters.ToList() }, clock.Today), clock.Today, CancellationToken.None);
    }

    private Task<List<GroupResult>> Group(string reportId, string column, params FilterSpec[] filters)
    {
        var r = catalog.Get(reportId);
        return r.GroupAsync(db, QueryValidator.ValidateOrThrow(r.Metadata, new ReportQuery { Filters = filters.ToList() }, clock.Today), clock.Today, column, null, 50, CancellationToken.None);
    }

    public async Task<DashboardSummaryDto> GetSummaryAsync(CancellationToken ct)
    {
        var today = clock.Today;
        var nowUtc = clock.UtcNow;

        // ---- cards (each one navigates to its report with the same filter) ----
        var defaults = await Count(ReportCatalog.InsuranceDefault);
        var defaultVendors = await catalog.Get(ReportCatalog.InsuranceDefault).DistinctCountAsync(db, new ValidatedQuery(), today, "vendorNumber", ct);
        var active = await Count(ReportCatalog.ActiveAccounts, F("accountStatus", "in", values: ActiveStatuses));
        var totalAccounts = await Count(ReportCatalog.ActiveAccounts);
        var compliant = await Count(ReportCatalog.Compliance, F("complianceStatus", "eq", ComplianceLabels.Compliant));
        var nonCompliant = await Count(ReportCatalog.Compliance, F("complianceStatus", "eq", ComplianceLabels.NonCompliant));
        var waived = await Count(ReportCatalog.WaivedDeficiencies);
        var activeWaivers = await Count(ReportCatalog.WaivedDeficiencies, F("waiverStatus", "eq", WaiverStatuses.Active));
        var highRisk = await Count(ReportCatalog.VendorRisk, F("riskType", "eq", RiskTypes.High));
        var lowRisk = await Count(ReportCatalog.VendorRisk, F("riskType", "eq", RiskTypes.Low));
        var riskFree = await Count(ReportCatalog.VendorRisk, F("riskType", "eq", RiskTypes.Free));
        var vendors = compliant + nonCompliant;
        var rate = vendors == 0 ? 0 : Math.Round(compliant * 100m / vendors, 1);

        var cards = new List<DashboardCardDto>
        {
            new("defaults", "Insurance default records", defaults, defaults.ToString("N0", Us), "report", "bad", ReportCatalog.InsuranceDefault, [], $"{defaultVendors:N0} insureds in default"),
            new("active", "Active accounts", active, active.ToString("N0", Us), "how_to_reg", "good", ReportCatalog.ActiveAccounts, [F("accountStatus", "in", values: ActiveStatuses)], $"of {totalAccounts:N0} accounts (excludes ARC/CRP)"),
            new("compliant", "Compliant vendors", compliant, compliant.ToString("N0", Us), "verified", "good", ReportCatalog.Compliance, [F("complianceStatus", "eq", ComplianceLabels.Compliant)], $"{rate.ToString("0.#", Us)}% compliance rate"),
            new("nonCompliant", "Non-compliant vendors", nonCompliant, nonCompliant.ToString("N0", Us), "gpp_bad", "warn", ReportCatalog.Compliance, [F("complianceStatus", "eq", ComplianceLabels.NonCompliant)], "major deficiency not waived"),
            new("waived", "Waived deficiencies", waived, waived.ToString("N0", Us), "verified_user", "info", ReportCatalog.WaivedDeficiencies, [], $"{activeWaivers:N0} currently active"),
            new("highRisk", "High-risk vendors", highRisk, highRisk.ToString("N0", Us), "shield", "bad", ReportCatalog.VendorRisk, [F("riskType", "eq", RiskTypes.High)], $"{lowRisk:N0} low risk · {riskFree:N0} risk-free"),
        };

        // ---- monthly trends (last 12 months) ----
        var start = new DateTime(today.Year, today.Month, 1).AddMonths(-11);
        var labels = new List<string>();
        var months = new List<string>();
        var defaultTrend = new List<decimal>();
        var activationTrend = new List<decimal>();
        var waiverTrend = new List<decimal>();
        for (var i = 0; i < 12; i++)
        {
            var from = start.AddMonths(i);
            var to = from.AddMonths(1).AddDays(-1);
            var (f, t) = (from.ToString("yyyy-MM-dd"), to.ToString("yyyy-MM-dd"));
            labels.Add(from.ToString("MMM yy", CultureInfo.InvariantCulture));
            months.Add(f);
            defaultTrend.Add(await Count(ReportCatalog.InsuranceDefault, F("defaultDate", "between", f, t)));
            activationTrend.Add(await Count(ReportCatalog.ActiveAccounts, F("activationDate", "between", f, t)));
            waiverTrend.Add(await Count(ReportCatalog.WaivedDeficiencies, F("addedDate", "between", f, t)));
        }
        var history = await db.StatusHistory.Where(h => h.Date >= start).GroupBy(h => h.Date)
            .Select(g => new { Date = g.Key, Total = g.Count(), Compliant = g.Count(x => x.IsCompliant) }).ToListAsync(ct);
        var complianceTrend = Enumerable.Range(0, 12).Select(i =>
        {
            var m = start.AddMonths(i);
            var h = history.FirstOrDefault(x => x.Date.Year == m.Year && x.Date.Month == m.Month);
            return h is null || h.Total == 0 ? 0m : Math.Round(h.Compliant * 100m / h.Total, 1);
        }).ToList();

        // ---- business-unit statistics ----
        var buDefaults = await Group(ReportCatalog.InsuranceDefault, "businessUnit");
        var buActive = await Group(ReportCatalog.ActiveAccounts, "businessUnit", F("accountStatus", "in", values: ActiveStatuses));
        var buCompliant = await Group(ReportCatalog.Compliance, "businessUnit", F("complianceStatus", "eq", ComplianceLabels.Compliant));
        var buNon = await Group(ReportCatalog.Compliance, "businessUnit", F("complianceStatus", "eq", ComplianceLabels.NonCompliant));
        var buWaived = await Group(ReportCatalog.WaivedDeficiencies, "businessUnit");
        var buHigh = await Group(ReportCatalog.VendorRisk, "businessUnit", F("riskType", "eq", RiskTypes.High));
        var buLow = await Group(ReportCatalog.VendorRisk, "businessUnit", F("riskType", "eq", RiskTypes.Low));
        var buFree = await Group(ReportCatalog.VendorRisk, "businessUnit", F("riskType", "eq", RiskTypes.Free));
        var units = await db.BusinessUnits.AsNoTracking().Where(b => b.MasterBusinessUnitId != null)
            .Select(b => new { b.Name, Master = b.MasterBusinessUnit!.Name }).ToListAsync(ct);
        int G(List<GroupResult> g, string bu) => g.FirstOrDefault(x => x.Key == bu)?.Count ?? 0;
        var buStats = units.Select(u =>
        {
            var c = G(buCompliant, u.Name); var n = G(buNon, u.Name);
            return new BusinessUnitStatDto(u.Name, u.Master, G(buDefaults, u.Name), G(buActive, u.Name), c, n, G(buWaived, u.Name), c + n == 0 ? 0 : Math.Round(c * 100m / (c + n), 1), G(buHigh, u.Name), G(buLow, u.Name), G(buFree, u.Name));
        }).OrderByDescending(b => b.ActiveAccounts).ToList();

        // ---- usage / history ----
        string Name(string id) => catalog.Find(id)?.Metadata.Name ?? id;
        var historyHelper = new HistoryService(db, user, clock, catalog);
        var since30 = nowUtc.AddDays(-30);
        var runs30 = await db.ReportRuns.AsNoTracking().Where(r => r.RunAt >= since30).Select(r => new { r.ReportId }).ToListAsync(ct);
        var accessed = await db.ReportRuns.AsNoTracking().Where(r => r.Source != RunSources.Export)
            .OrderByDescending(r => r.RunAt).ThenByDescending(r => r.Id).Take(40).ToListAsync(ct);
        var recentlyAccessed = accessed.GroupBy(r => (r.ReportId, r.QueryJson, r.NaturalLanguageQuery)).Select(g => g.First()).Take(8).Select(historyHelper.ToDto).ToList();
        var generated = await db.ReportRuns.AsNoTracking().Where(r => r.Source == RunSources.Export)
            .OrderByDescending(r => r.RunAt).ThenByDescending(r => r.Id).Take(8).ToListAsync(ct);
        var activityRows = await db.ReportRuns.AsNoTracking().OrderByDescending(r => r.RunAt).ThenByDescending(r => r.Id).Take(10).ToListAsync(ct);
        var activity = activityRows.Select(r => new ActivityDto(r.Id,
            r.Source switch { RunSources.Ai => "auto_awesome", RunSources.Voice => "mic", RunSources.Export => "download", RunSources.Saved => "bookmark", _ => "table_view" },
            r.Source switch
            {
                RunSources.Ai => $"AI query on {Name(r.ReportId)}",
                RunSources.Voice => $"Voice search on {Name(r.ReportId)}",
                RunSources.Export => $"Exported {Name(r.ReportId)} ({r.ExportFormat?.ToUpperInvariant()})",
                RunSources.Saved => $"Ran a saved {Name(r.ReportId)}",
                _ => $"Viewed {Name(r.ReportId)}",
            },
            r.NaturalLanguageQuery is { Length: > 0 } nl ? $"“{nl}” · {r.RecordCount:N0} records" : $"{r.RecordCount:N0} records",
            DateTime.SpecifyKind(r.RunAt, DateTimeKind.Utc), r.ReportId, r.Source)).ToList();

        return new DashboardSummaryDto
        {
            Cards = cards,
            TrendLabels = labels,
            TrendMonths = months,
            MonthlyTrends =
            [
                new TrendSeriesDto("Default records", ReportCatalog.InsuranceDefault, defaultTrend, "number"),
                new TrendSeriesDto("Account activations", ReportCatalog.ActiveAccounts, activationTrend, "number"),
                new TrendSeriesDto("Waivers added", ReportCatalog.WaivedDeficiencies, waiverTrend, "number"),
                new TrendSeriesDto("Compliance rate %", ReportCatalog.Compliance, complianceTrend, "percent"),
            ],
            BusinessUnits = buStats,
            RecentlyAccessed = recentlyAccessed,
            RecentlyGenerated = generated.Select(historyHelper.ToDto).ToList(),
            UsageByReport = catalog.All.Select(r => new ReportUsageDto(r.Metadata.Id, r.Metadata.Name, runs30.Count(x => x.ReportId == r.Metadata.Id))).ToList(),
            RecentActivity = activity,
            Recommendations = await RecommendationsAsync(),
            SavedReports = await db.SavedReports.CountAsync(s => s.UserName == user.UserName, ct),
            RunsLast30Days = runs30.Count,
            GeneratedAt = nowUtc,
        };
    }

    private async Task<List<RecommendationDto>> RecommendationsAsync()
    {
        var list = new List<RecommendationDto>();
        async Task Add(string reportId, string title, string detailFormat, string severity, string icon, params FilterSpec[] filters)
        {
            var count = await Count(reportId, filters);
            if (count > 0) list.Add(new RecommendationDto(title, string.Format(CultureInfo.InvariantCulture, detailFormat, count), severity, icon, reportId, new ReportQuery { Filters = filters.ToList() }, count));
        }
        await Add(ReportCatalog.InsuranceDefault, "Resolve open major deficiencies in default", "{0} default records are major deficiencies without a waiver.", "critical", "priority_high", F("defaultStatus", "eq", "Open – Major"));
        await Add(ReportCatalog.Compliance, "Request renewal certificates", "{0} vendors have a certificate expiring within 30 days.", "warning", "event", F("daysToExpiration", "between", "0", "30"));
        await Add(ReportCatalog.WaivedDeficiencies, "Review waivers expiring soon", "{0} waivers expire within 30 days.", "warning", "verified_user", F("daysUntilExpiry", "between", "0", "30"));
        await Add(ReportCatalog.InsuranceDefault, "Escalate long-running defaults", "{0} default records have been in default for 90+ days.", "info", "hourglass_bottom", F("daysInDefault", "gte", "90"));
        await Add(ReportCatalog.VendorRisk, "Review high-risk vendors", "{0} vendors are high risk: elevated or high risk class, or a major deficiency that is not waived.", "critical", "shield", F("riskType", "eq", RiskTypes.High));
        return list;
    }
}
