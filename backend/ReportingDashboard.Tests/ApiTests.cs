using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Xunit;

namespace ReportingDashboard.Tests;

public class ApiTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private readonly HttpClient _client = factory.CreateAuthenticatedClient();
    private static readonly string[] Reports = ["insurance-default", "active-accounts", "compliance", "waived-deficiencies", "vendor-risk"];

    private static async Task<JsonNode> Data(HttpResponseMessage res)
    {
        var body = JsonNode.Parse(await res.Content.ReadAsStringAsync())!;
        Assert.True(body["success"]!.GetValue<bool>(), body.ToJsonString());
        return body["data"]!;
    }

    [Fact]
    public async Task Lists_the_reports_with_record_counts()
    {
        var arr = (await Data(await _client.GetAsync("/api/reports"))).AsArray();
        Assert.Equal(Reports, arr.Select(r => r!["id"]!.GetValue<string>()));
        Assert.All(arr, r => Assert.True(r!["totalRecords"]!.GetValue<int>() > 0));
    }

    [Theory]
    [InlineData("insurance-default")]
    [InlineData("active-accounts")]
    [InlineData("compliance")]
    [InlineData("waived-deficiencies")]
    [InlineData("vendor-risk")]
    public async Task Each_report_loads_data_summary_analytics_and_ai_analysis(string id)
    {
        var meta = await Data(await _client.GetAsync($"/api/reports/{id}"));
        Assert.True(meta["columns"]!.AsArray().Count >= 12);

        var search = await Data(await _client.PostAsJsonAsync($"/api/reports/{id}/search", new { page = 2, pageSize = 5 }));
        Assert.Equal(5, search["rows"]!.AsArray().Count);

        var summary = await Data(await _client.GetAsync($"/api/reports/{id}/summary"));
        Assert.Equal(search["total"]!.GetValue<int>(), summary["totalRecords"]!.GetValue<int>());
        Assert.NotEmpty(summary["kpis"]!.AsArray());

        var analytics = await Data(await _client.GetAsync($"/api/reports/{id}/analytics"));
        Assert.True(analytics["charts"]!.AsArray().Count >= 4);

        var ai = await Data(await _client.PostAsJsonAsync($"/api/reports/{id}/ai-analysis", new { }));
        Assert.Equal(search["total"]!.GetValue<int>(), ai["basedOnRecords"]!.GetValue<int>());
        Assert.False(string.IsNullOrWhiteSpace(ai["executiveSummary"]!.GetValue<string>()));
        Assert.Equal("demo", ai["mode"]!.GetValue<string>());
    }

    [Fact]
    public async Task Analytics_respect_filters_passed_in_the_q_parameter()
    {
        var all = await Data(await _client.GetAsync("/api/reports/compliance/analytics"));
        var q = Uri.EscapeDataString("{\"filters\":[{\"field\":\"complianceStatus\",\"operator\":\"eq\",\"value\":\"Non-Compliant\"}]}");
        var filtered = await Data(await _client.GetAsync($"/api/reports/compliance/analytics?q={q}"));
        Assert.True(filtered["totalRecords"]!.GetValue<int>() < all["totalRecords"]!.GetValue<int>());
        var bad = await _client.GetAsync("/api/reports/compliance/analytics?q=not-json");
        Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
    }

    [Fact]
    public async Task Invalid_query_returns_400_and_unknown_report_404()
    {
        var res = await _client.PostAsJsonAsync("/api/reports/waived-deficiencies/search", new { filters = new[] { new { field = "waiverStatus", @operator = "eq", value = "Imaginary" } } });
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
        var body = JsonNode.Parse(await res.Content.ReadAsStringAsync())!;
        Assert.False(body["success"]!.GetValue<bool>());
        Assert.NotEmpty(body["errors"]!.AsArray());
        Assert.Equal(HttpStatusCode.NotFound, (await _client.PostAsJsonAsync("/api/reports/issuance/search", new { })).StatusCode);
    }

    [Fact]
    public async Task Export_endpoint_returns_data_and_analytics_files()
    {
        foreach (var kind in new[] { "data", "analytics" })
        foreach (var (format, type) in new[] { ("xlsx", "spreadsheetml"), ("pdf", "pdf"), ("csv", "text/csv"), ("html", "text/html") })
        {
            var res = await _client.PostAsJsonAsync("/api/reports/waived-deficiencies/export", new
            {
                format, kind,
                query = new { filters = new[] { new { field = "waiverStatus", @operator = "eq", value = "Active" } } },
                columns = new[] { new { key = "vendorName", width = 200 }, new { key = "daysUntilExpiry", width = 100 } },
            });
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            Assert.Contains(type, res.Content.Headers.ContentType!.ToString());
            Assert.True(int.Parse(res.Headers.GetValues("X-Export-Rows").First()) > 0);
        }
    }

    [Fact]
    public async Task Column_preferences_round_trip_and_reset()
    {
        var def = await Data(await _client.GetAsync("/api/columns/waived-deficiencies"));
        Assert.True(def["isDefault"]!.GetValue<bool>());
        var cols = def["columns"]!.AsArray().Select(c => new
        {
            key = c!["key"]!.GetValue<string>(),
            visible = c["key"]!.GetValue<string>() is "vendorName" or "reasonCode",
            width = 222,
            order = c["key"]!.GetValue<string>() == "reasonCode" ? -1 : c["order"]!.GetValue<int>(),
        }).ToList();
        await Data(await _client.PostAsJsonAsync("/api/columns/preferences", new { reportId = "waived-deficiencies", columns = cols }));
        var after = await Data(await _client.GetAsync("/api/columns/waived-deficiencies"));
        var visible = after["columns"]!.AsArray().Where(c => c!["visible"]!.GetValue<bool>()).Select(c => c!["key"]!.GetValue<string>()).ToList();
        Assert.Equal(["reasonCode", "vendorName"], visible);
        Assert.True((await Data(await _client.DeleteAsync("/api/columns/waived-deficiencies")))["isDefault"]!.GetValue<bool>());
    }

    [Fact]
    public async Task Ai_query_supports_follow_ups_and_summaries()
    {
        var first = await Data(await _client.PostAsJsonAsync("/api/ai/query", new { text = "Find non-compliant vendors", pageSize = 5 }));
        Assert.Equal("compliance", first["reportId"]!.GetValue<string>());
        var total = first["result"]!["total"]!.GetValue<int>();

        var follow = await Data(await _client.PostAsJsonAsync("/api/ai/query", new
        {
            text = "only the ones in Construction Services",
            context = new { reportId = "compliance", query = first["query"] },
        }));
        Assert.Equal("followUp", follow["intent"]!.GetValue<string>());
        Assert.True(follow["result"]!["total"]!.GetValue<int>() < total);

        var summary = await Data(await _client.PostAsJsonAsync("/api/ai/query", new { text = "Summarize the currently opened report", context = new { reportId = "insurance-default" } }));
        Assert.Equal("analysis", summary["intent"]!.GetValue<string>());
        Assert.NotNull(summary["analysis"]!["riskIndicators"]);

        Assert.Equal(HttpStatusCode.BadRequest, (await _client.PostAsJsonAsync("/api/ai/query", new { text = "" })).StatusCode);
    }

    [Fact]
    public async Task Dashboard_cards_link_to_reports_and_match_report_counts()
    {
        var dash = await Data(await _client.GetAsync("/api/dashboard/summary"));
        var cards = dash["cards"]!.AsArray();
        Assert.Equal(6, cards.Count);
        foreach (var c in cards)
        {
            var reportId = c!["reportId"]!.GetValue<string>();
            var search = await Data(await _client.PostAsJsonAsync($"/api/reports/{reportId}/search", new { filters = c["filters"], pageSize = 1 }));
            Assert.Equal(c["value"]!.GetValue<int>(), search["total"]!.GetValue<int>());
        }
        Assert.Equal(12, dash["trendLabels"]!.AsArray().Count);
        Assert.Equal(12, dash["businessUnits"]!.AsArray().Count);
        Assert.NotNull(dash["recentlyAccessed"]);
        Assert.NotNull(dash["recentlyGenerated"]);
    }

    [Fact]
    public async Task Saved_reports_crud_history_and_health()
    {
        var created = await Data(await _client.PostAsJsonAsync("/api/saved-reports", new
        {
            name = "Test – critical", reportId = "compliance",
            query = new { filters = new[] { new { field = "riskClass", @operator = "eq", value = "High" } } }, isFavorite = true,
        }));
        var id = created["id"]!.GetValue<int>();
        Assert.Contains((await Data(await _client.GetAsync("/api/saved-reports"))).AsArray(), s => s!["id"]!.GetValue<int>() == id);
        Assert.Equal(HttpStatusCode.OK, (await _client.DeleteAsync($"/api/saved-reports/{id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await _client.GetAsync($"/api/saved-reports/{id}")).StatusCode);
        Assert.True((await Data(await _client.GetAsync("/api/history?pageSize=5")))["total"]!.GetValue<int>() > 0);
        Assert.Equal(HttpStatusCode.OK, (await _client.GetAsync("/api/health")).StatusCode);
    }
}
