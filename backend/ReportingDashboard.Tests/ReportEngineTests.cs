using Microsoft.EntityFrameworkCore;
using ReportingDashboard.Application.Reports;
using ReportingDashboard.Application.Services;
using ReportingDashboard.Domain.Entities;
using Xunit;

namespace ReportingDashboard.Tests;

public class ReportEngineTests(SeededDbFixture fixture) : IClassFixture<SeededDbFixture>
{
    private readonly SeededDb _s = fixture.Data;
    private DateTime Today => SeededDb.Today;

    private async Task<ReportPageData> Run(string reportId, ReportQuery q, bool paged = true)
    {
        var report = _s.Catalog.Get(reportId);
        var vq = QueryValidator.ValidateOrThrow(report.Metadata, q, Today, allowLargePage: !paged);
        return await report.QueryAsync(_s.Db, vq, Today, paged, CancellationToken.None);
    }

    private static ReportQuery All(params FilterSpec[] f) => new() { Filters = f.ToList(), PageSize = 500 };

    [Fact]
    public async Task Seed_data_is_deterministic_and_interconnected()
    {
        Assert.Equal(SeededDb.InsuredCount, await _s.Db.Insureds.CountAsync());
        Assert.True(await _s.Db.Deficiencies.CountAsync() > 60);
        Assert.True(await _s.Db.Waivers.CountAsync() > 10);
        Assert.Equal(0, await _s.Db.Waivers.CountAsync(w => w.InsuredId != w.Deficiency!.InsuredId));

        using var second = new SeededDb();
        var a = await _s.Db.Deficiencies.OrderBy(d => d.Id).Select(d => new { d.Insured!.VendorNumber, d.DeficiencyMasterId, d.CreatedDate }).Take(30).ToListAsync();
        var b = await second.Db.Deficiencies.OrderBy(d => d.Id).Select(d => new { d.Insured!.VendorNumber, d.DeficiencyMasterId, d.CreatedDate }).Take(30).ToListAsync();
        Assert.Equal(a, b);
    }

    [Fact]
    public async Task Insurance_default_follows_the_legacy_rule()
    {
        var page = await Run(ReportCatalog.InsuranceDefault, All());
        // Expected: deficiencies of ACC insureds whose status date + notice days (vendor type, else 'All') has passed.
        var notice = await _s.Db.NoticeParams.ToDictionaryAsync(n => n.VendorType, n => n.NcnsDays);
        var expected = (await _s.Db.Deficiencies.Include(d => d.Insured).Where(d => d.Insured!.StatusCode == "ACC").ToListAsync())
            .Count(d => d.Insured!.StatusDate!.Value.AddDays(notice.GetValueOrDefault(d.Insured.VendorType, notice["All"])) <= Today);
        Assert.Equal(expected, page.Total);
        Assert.True(page.Total > 10);
        Assert.All(page.Rows, r => Assert.True((int)r["daysInDefault"]! >= (int)r["noticeDays"]!));
    }

    [Fact]
    public async Task Default_status_reflects_active_waivers_and_severity()
    {
        var waived = await Run(ReportCatalog.InsuranceDefault, All(new FilterSpec { Field = "defaultStatus", Operator = "eq", Value = "Waived" }));
        var ids = waived.Rows.Select(r => (int)r["id"]!).ToList();
        foreach (var id in ids)
            Assert.True(await _s.Db.Waivers.AnyAsync(w => w.DeficiencyId == id && w.EffectiveDate <= Today && w.ExpirationDate >= Today));
        var major = await Run(ReportCatalog.InsuranceDefault, All(new FilterSpec { Field = "defaultStatus", Operator = "eq", Value = "Open – Major" }));
        Assert.All(major.Rows, r => Assert.Equal("Major", r["severity"]));
    }

    [Fact]
    public async Task Days_since_filter_and_sort_are_rewritten_to_the_date_column()
    {
        var page = await Run(ReportCatalog.InsuranceDefault, new ReportQuery
        {
            Filters = [new FilterSpec { Field = "daysInDefault", Operator = "gte", Value = "90" }],
            Sort = [new SortSpec { Field = "daysInDefault", Direction = "desc" }],
            PageSize = 500,
        });
        var days = page.Rows.Select(r => (int)r["daysInDefault"]!).ToList();
        Assert.NotEmpty(days);
        Assert.All(days, d => Assert.True(d >= 90));
        Assert.Equal(days.OrderByDescending(d => d), days);
    }

    [Fact]
    public async Task Days_until_filter_matches_certificate_expiration()
    {
        var page = await Run(ReportCatalog.Compliance, All(new FilterSpec { Field = "daysToExpiration", Operator = "between", Value = "0", ValueTo = "30" }));
        Assert.True(page.Total > 0);
        Assert.All(page.Rows, r => Assert.InRange((int)r["daysToExpiration"]!, 0, 30));
    }

    [Fact]
    public async Task Active_accounts_kpi_uses_legacy_definition()
    {
        var active = await Run(ReportCatalog.ActiveAccounts, All(new FilterSpec { Field = "accountStatus", Operator = "in", Values = ["Active", "Default", "Referral", "Pending"] }));
        var expected = await _s.Db.Insureds.CountAsync(i => i.StatusCode != "ARC" && i.StatusCode != "CRP");
        Assert.Equal(expected, active.Total);
        var inactive = await Run(ReportCatalog.ActiveAccounts, All(new FilterSpec { Field = "accountStatus", Operator = "eq", Value = "Inactive" }));
        Assert.All(inactive.Rows, r => Assert.Contains((string)r["statusCode"]!, new[] { "ARC", "CRP" }));
    }

    [Fact]
    public async Task Compliance_status_means_no_unwaived_major_deficiency()
    {
        var non = await Run(ReportCatalog.Compliance, All(new FilterSpec { Field = "complianceStatus", Operator = "eq", Value = "Non-Compliant" }));
        Assert.All(non.Rows, r => Assert.True((int)r["majorDeficiencies"]! > 0));
        var ok = await Run(ReportCatalog.Compliance, All(new FilterSpec { Field = "complianceStatus", Operator = "eq", Value = "Compliant" }));
        Assert.All(ok.Rows, r => Assert.Equal(0, (int)r["majorDeficiencies"]!));
        Assert.Equal(await _s.Db.Insureds.CountAsync(i => i.StatusCode != "ARC" && i.StatusCode != "CRP"), non.Total + ok.Total);
    }

    [Fact]
    public async Task Waiver_status_is_derived_from_dates()
    {
        var page = await Run(ReportCatalog.WaivedDeficiencies, All());
        Assert.Equal(await _s.Db.Waivers.CountAsync(), page.Total);
        foreach (var r in page.Rows)
        {
            var eff = (DateTime)r["effectiveDate"]!; var exp = (DateTime)r["expirationDate"]!;
            var expected = eff > Today ? "Future" : exp < Today ? "Expired" : "Active";
            Assert.Equal(expected, r["waiverStatus"]);
        }
    }

    [Fact]
    public async Task Sorting_and_paging_are_server_side_and_stable()
    {
        var sort = new List<SortSpec> { new() { Field = "outstandingDeficiencies", Direction = "desc" } };
        var p1 = await Run(ReportCatalog.Compliance, new ReportQuery { Sort = sort, PageSize = 10 });
        var p2 = await Run(ReportCatalog.Compliance, new ReportQuery { Sort = sort, PageSize = 10, Page = 2 });
        var values = p1.Rows.Concat(p2.Rows).Select(r => (int)r["outstandingDeficiencies"]!).ToList();
        Assert.Equal(values.OrderByDescending(x => x), values);
        Assert.Empty(p1.Rows.Select(r => r["id"]).Intersect(p2.Rows.Select(r => r["id"])));
    }

    [Fact]
    public async Task Search_and_contains_on_aggregated_categories()
    {
        var page = await Run(ReportCatalog.Compliance, All(new FilterSpec { Field = "deficiencyCategories", Operator = "contains", Value = "Endorsements" }));
        Assert.True(page.Total > 0);
        Assert.All(page.Rows, r => Assert.Contains("Endorsements", (string)r["deficiencyCategories"]!));
        var search = await Run(ReportCatalog.WaivedDeficiencies, new ReportQuery { Search = "limit", PageSize = 500 });
        Assert.NotEmpty(search.Rows);
        Assert.All(search.Rows, r => Assert.Contains(r.Values.OfType<string>(), v => v.Contains("limit", StringComparison.OrdinalIgnoreCase)));
        var compSearch = await Run(ReportCatalog.Compliance, new ReportQuery { Search = "electrical", PageSize = 500 });
        Assert.NotEmpty(compSearch.Rows);
    }

    [Fact]
    public async Task Analytics_kpis_and_charts_are_computed_from_filtered_rows()
    {
        var svc = new ReportAnalyticsService(_s.Db, _s.Catalog, _s.Clock);
        var bu = "Construction Services";
        var a = await svc.AnalyticsAsync(ReportCatalog.Compliance, new ReportQuery { Filters = [new FilterSpec { Field = "businessUnit", Operator = "eq", Value = bu }] }, CancellationToken.None);
        var rows = (await Run(ReportCatalog.Compliance, All(new FilterSpec { Field = "businessUnit", Operator = "eq", Value = bu }))).Rows;
        Assert.Equal(rows.Count, a.TotalRecords);
        Assert.Equal(rows.Count(r => (string)r["complianceStatus"]! == "Non-Compliant"), (int)a.Kpis.First(k => k.Key == "nonCompliant").Value);
        Assert.Equal(rows.Sum(r => (int)r["outstandingDeficiencies"]!), (int)a.Kpis.First(k => k.Key == "outstanding").Value);
        var donut = a.Charts.First(c => c.Key == "byStatus");
        Assert.Equal(rows.Count, (int)donut.Points.Sum(p => p.Values[0]));
        Assert.All(donut.Points, p => Assert.Equal("complianceStatus", p.DrillDown![0].Field));
        var byBu = a.Charts.First(c => c.Key == "byBu");
        Assert.Single(byBu.Points);
        Assert.Equal(12, a.Charts.First(c => c.Key == "monthly").Points.Count);
        var cat = a.Charts.First(c => c.Key == "byCategory");
        Assert.All(cat.Points, p => Assert.Equal("contains", p.DrillDown![0].Operator));
    }

    [Fact]
    public async Task Group_and_distinct_count_are_exact()
    {
        var report = _s.Catalog.Get(ReportCatalog.InsuranceDefault);
        var groups = await report.GroupAsync(_s.Db, new ValidatedQuery(), Today, "insuranceType", null, 10, CancellationToken.None);
        var total = await report.CountAsync(_s.Db, new ValidatedQuery(), Today, CancellationToken.None);
        Assert.Equal(total, groups.Sum(g => g.Count));
        var vendors = await report.DistinctCountAsync(_s.Db, new ValidatedQuery(), Today, "vendorNumber", CancellationToken.None);
        var rows = (await Run(ReportCatalog.InsuranceDefault, All())).Rows;
        Assert.Equal(rows.Select(r => r["vendorNumber"]).Distinct().Count(), vendors);
        await Assert.ThrowsAsync<ReportingDashboard.Application.Common.ValidationException>(() =>
            report.SumAsync(_s.Db, new ValidatedQuery(), Today, "carrier", CancellationToken.None));
    }
}

public sealed class SeededDbFixture : IDisposable
{
    public SeededDb Data { get; } = new();
    public void Dispose() => Data.Dispose();
}
