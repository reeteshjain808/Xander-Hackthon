using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using ReportingDashboard.Application.Ai;
using ReportingDashboard.Application.Reports;
using ReportingDashboard.Application.Services;
using ReportingDashboard.Infrastructure.Ai;
using Xunit;

namespace ReportingDashboard.Tests;

public class DemoQueryParserTests(SeededDbFixture fixture) : IClassFixture<SeededDbFixture>
{
    private readonly SeededDb _s = fixture.Data;

    [Theory]
    [InlineData("Show all active accounts.", ReportCatalog.ActiveAccounts, "accountStatus", "in", "Default")]
    [InlineData("Find non-compliant vendors", ReportCatalog.Compliance, "complianceStatus", "eq", "Non-Compliant")]
    [InlineData("Show certificates expiring within 30 days", ReportCatalog.Compliance, "daysToExpiration", "between", "0")]
    [InlineData("Generate this month's compliance report", ReportCatalog.Compliance, "lastReviewedDate", "between", "startOfMonth")]
    [InlineData("Show defaults older than 90 days", ReportCatalog.InsuranceDefault, "daysInDefault", "gte", "90")]
    [InlineData("show waivers expiring within 30 days", ReportCatalog.WaivedDeficiencies, "daysUntilExpiry", "between", "0")]
    [InlineData("show inactive accounts", ReportCatalog.ActiveAccounts, "accountStatus", "eq", "Inactive")]
    [InlineData("Show accounts activated this month", ReportCatalog.ActiveAccounts, "activationDate", "between", "startOfMonth")]
    [InlineData("show expired waivers", ReportCatalog.WaivedDeficiencies, "waiverStatus", "eq", "Expired")]
    [InlineData("defaults in Construction Services", ReportCatalog.InsuranceDefault, "businessUnit", "eq", "Construction Services")]
    public async Task Example_requests_map_to_report_and_filter(string text, string reportId, string field, string op, string value)
    {
        var plan = DemoQueryParser.Parse(text, await _s.ContextAsync());
        Assert.Equal(reportId, plan.ReportId);
        Assert.Contains(plan.Filters, f => f.Field == field && f.Operator == op && (f.Value == value || (f.Values?.Contains(value) ?? false)));
    }

    [Theory]
    [InlineData("Show waived deficiencies", ReportCatalog.WaivedDeficiencies)]
    [InlineData("Show all waived deficiencies", ReportCatalog.WaivedDeficiencies)]
    [InlineData("Show outstanding deficiencies", ReportCatalog.Compliance)]
    [InlineData("insurance default report", ReportCatalog.InsuranceDefault)]
    public async Task Picks_the_right_report(string text, string reportId) =>
        Assert.Equal(reportId, DemoQueryParser.Parse(text, await _s.ContextAsync()).ReportId);

    [Fact]
    public async Task Defaults_by_business_unit_is_a_count_breakdown()
    {
        var plan = DemoQueryParser.Parse("Find insurance defaults by business unit", await _s.ContextAsync());
        Assert.Equal(ReportCatalog.InsuranceDefault, plan.ReportId);
        Assert.Equal("groupBy", plan.Analytics!.Type);
        Assert.Equal("businessUnit", plan.Analytics.GroupBy);
        Assert.Equal("count", plan.Analytics.Metric);
    }

    [Fact]
    public async Task Compare_compliance_across_business_units_is_a_group_comparison()
    {
        var plan = DemoQueryParser.Parse("Compare compliance across business units", await _s.ContextAsync());
        Assert.Equal(ReportCatalog.Compliance, plan.ReportId);
        Assert.Equal("compareGroups", plan.Analytics!.Type);
        Assert.Equal("businessUnit", plan.Analytics.GroupBy);
    }

    [Fact]
    public async Task Follow_up_questions_refine_the_previous_view()
    {
        var ctx = await _s.ContextAsync();
        var conversation = new AiConversationContext
        {
            ReportId = ReportCatalog.Compliance,
            Query = new ReportQuery { Filters = [new FilterSpec { Field = "complianceStatus", Operator = "eq", Value = "Non-Compliant" }] },
        };
        var plan = DemoQueryParser.Parse("only the ones in Construction Services", ctx, null, conversation);
        Assert.True(plan.IsFollowUp);
        Assert.Equal(ReportCatalog.Compliance, plan.ReportId);
        Assert.Contains(plan.Filters, f => f.Field == "complianceStatus");
        Assert.Contains(plan.Filters, f => f.Field == "businessUnit" && f.Value == "Construction Services");
    }

    [Fact]
    public void Analysis_intent_detection()
    {
        Assert.True(DemoQueryParser.IsAnalysisRequest("Summarize the currently opened report"));
        Assert.True(DemoQueryParser.RefersToCurrent("Summarize the currently opened report"));
        Assert.False(DemoQueryParser.IsAnalysisRequest("Show waived deficiencies"));
    }

    [Fact]
    public async Task Unrelated_requests_do_not_pick_a_report()
    {
        var plan = DemoQueryParser.Parse("what's the weather like in Paris", await _s.ContextAsync());
        Assert.Null(plan.ReportId);
        Assert.Equal("low", plan.Confidence);
    }

    [Fact]
    public async Task Every_plan_from_the_parser_passes_server_validation()
    {
        var ctx = await _s.ContextAsync();
        foreach (var report in _s.Catalog.All)
        foreach (var q in report.Metadata.SampleQuestions)
        {
            var plan = DemoQueryParser.Parse(q, ctx);
            Assert.NotNull(plan.ReportId);
            var meta = _s.Catalog.Get(plan.ReportId!).Metadata;
            var (vq, errors) = QueryValidator.Validate(meta, new ReportQuery { Filters = plan.Filters, Sort = plan.Sort, Search = plan.Search }, SeededDb.Today);
            Assert.True(vq is not null, $"'{q}' produced an invalid plan: {string.Join("; ", errors)}");
        }
    }

    [Fact]
    public async Task Claude_planner_prompt_contains_catalog_and_legacy_rules_but_no_records()
    {
        var prompt = ClaudeAiProvider.BuildPlannerSystemPrompt(await _s.ContextAsync());
        foreach (var r in _s.Catalog.All) Assert.Contains(r.Metadata.Id, prompt);
        Assert.Contains("never write SQL", prompt);
        Assert.Contains("compareGroups", prompt);
        Assert.Contains("Construction Services", prompt);   // lookup values ground the model
        Assert.DoesNotContain("V100001", prompt);           // but no insured records are sent
    }

    [Fact]
    public void Resolver_uses_demo_mode_without_api_key()
    {
        var resolver = new AiProviderResolver(Options.Create(new AiOptions { Provider = "auto", ApiKey = null }), null, new DemoAiProvider());
        Assert.False(resolver.Primary.IsLive);
        Assert.Equal("demo", resolver.Status.Mode);
    }
}

/// <summary>AI assistant end-to-end over the seeded data, including a hostile fake "live" provider.</summary>
public class AiAssistantTests(SeededDbFixture fixture) : IClassFixture<SeededDbFixture>
{
    private readonly SeededDb _s = fixture.Data;

    private sealed class HostileProvider : IAiProvider
    {
        public string Name => "fake";
        public bool IsLive => true;
        public string? Model => "fake-model";
        public Task<AiQueryPlan> PlanQueryAsync(string userText, AiCatalogContext context, AiConversationContext? conversation, CancellationToken ct) => Task.FromResult(new AiQueryPlan
        {
            ReportId = ReportCatalog.Compliance,
            Filters =
            [
                new FilterSpec { Field = "complianceStatus", Operator = "eq", Value = "Non-Compliant" },
                new FilterSpec { Field = "1=1; DROP TABLE Insureds", Operator = "eq", Value = "x" },
                new FilterSpec { Field = "vendorName", Operator = "contains", Value = "' OR 1=1 --" },
                new FilterSpec { Field = "riskClass", Operator = "sql", Value = "anything" },
            ],
            Sort = [new SortSpec { Field = "passwordHash", Direction = "desc" }],
            Analytics = new AiAnalyticsSpec { Type = "groupBy", GroupBy = "deficiencyCategories; exec xp_cmdshell", Top = 5 },
            Interpretation = "Non-compliant vendors.",
        });
        public Task<string?> SummarizeAsync(string reportName, IReadOnlyList<InsightItem> facts, int recordCount, CancellationToken ct) => Task.FromResult<string?>("Live summary.");
    }

    private sealed class Resolver(IAiProvider primary) : IAiProviderResolver
    {
        public IAiProvider Primary { get; } = primary;
        public IAiProvider Demo { get; } = new DemoAiProvider();
        public AiStatusDto Status => new(Primary.IsLive ? "live" : "demo", Primary.Name, Primary.Model, Primary.IsLive, "");
    }

    private AiAssistantService Service(IAiProvider provider)
    {
        var resolver = new Resolver(provider);
        var history = new HistoryService(_s.Db, new TestUser(), _s.Clock, _s.Catalog);
        var reports = new ReportService(_s.Db, _s.Catalog, _s.Clock, history, NullLogger<ReportService>.Instance);
        var analytics = new ReportAnalyticsService(_s.Db, _s.Catalog, _s.Clock);
        var analysis = new ReportAiAnalysisService(analytics, _s.Clock, resolver, NullLogger<ReportAiAnalysisService>.Instance);
        return new AiAssistantService(_s.Db, _s.Catalog, _s.Clock, resolver, _s.Lookups, reports, analysis, NullLogger<AiAssistantService>.Instance);
    }

    [Fact]
    public async Task Invalid_ai_fields_are_dropped_and_only_validated_filters_execute()
    {
        var response = await Service(new HostileProvider()).QueryAsync(new AiQueryRequest { Text = "show bad vendors", PageSize = 10 }, CancellationToken.None);
        Assert.Equal("live", response.Mode);
        Assert.Equal(2, response.Query!.Filters.Count);
        Assert.DoesNotContain(response.Query.Filters, f => f.Field.Contains("DROP"));
        Assert.Empty(response.Query.Sort);
        Assert.Null(response.Analytics);
        Assert.True(response.Warnings.Count >= 3);
        Assert.Equal(0, response.Result!.Total); // the injection text is matched literally, so nothing matches
    }

    [Fact]
    public async Task Answers_match_the_actual_data()
    {
        var svc = Service(new DemoAiProvider());
        var r = await svc.QueryAsync(new AiQueryRequest { Text = "Find non-compliant vendors" }, CancellationToken.None);
        var report = _s.Catalog.Get(ReportCatalog.Compliance);
        var expected = await report.CountAsync(_s.Db, QueryValidator.ValidateOrThrow(report.Metadata, new ReportQuery
        {
            Filters = [new FilterSpec { Field = "complianceStatus", Operator = "eq", Value = "Non-Compliant" }],
        }, SeededDb.Today), SeededDb.Today, CancellationToken.None);
        Assert.Equal(expected, r.Result!.Total);
        Assert.Equal(expected, r.Analysis!.BasedOnRecords);
        Assert.Equal("demo", r.Analysis.Mode);
        Assert.NotEmpty(r.Analysis.KeyFindings);
        Assert.NotEmpty(r.Analysis.Recommendations);
    }

    [Fact]
    public async Task Summarize_current_report_returns_analysis_of_the_open_view()
    {
        var svc = Service(new DemoAiProvider());
        var r = await svc.QueryAsync(new AiQueryRequest
        {
            Text = "Summarize the currently opened report",
            Context = new AiConversationContext { ReportId = ReportCatalog.WaivedDeficiencies, Query = new ReportQuery { Filters = [new FilterSpec { Field = "waiverStatus", Operator = "eq", Value = "Active" }] } },
        }, CancellationToken.None);
        Assert.Equal("analysis", r.Intent);
        Assert.Equal(ReportCatalog.WaivedDeficiencies, r.ReportId);
        Assert.Equal(r.Result!.Total, r.Analysis!.BasedOnRecords);
        Assert.Contains("Waiver Status", r.Analysis.FilterSummary);
    }

    [Fact]
    public async Task Compliance_comparison_across_business_units_returns_rates()
    {
        var r = await Service(new DemoAiProvider()).QueryAsync(new AiQueryRequest { Text = "Compare compliance across business units" }, CancellationToken.None);
        Assert.NotNull(r.Analytics);
        Assert.Equal(12, r.Analytics!.Points.Count);
        Assert.All(r.Analytics.Points, p => Assert.InRange(p.Total, 0, 100));
        Assert.Equal(r.Analytics.Points.OrderByDescending(p => p.Total).Select(p => p.Label), r.Analytics.Points.Select(p => p.Label));
    }
}
