using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using ReportingDashboard.Application.Common;
using ReportingDashboard.Application.Services;
using Xunit;

namespace ReportingDashboard.Tests;

/// <summary>The dashboard chart selection: shared by all users, changed only by administrators.</summary>
public class DashboardChartTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static async Task<JsonNode> Data(HttpResponseMessage res)
    {
        var body = JsonNode.Parse(await res.Content.ReadAsStringAsync())!;
        Assert.True(body["success"]!.GetValue<bool>(), body.ToJsonString());
        return body["data"]!;
    }

    [Fact]
    public async Task Administrator_chooses_the_charts_and_every_user_sees_them()
    {
        var admin = factory.CreateAuthenticatedClient("demo.admin");
        var user = factory.CreateAuthenticatedClient("demo.user");

        Assert.False((await Data(await user.GetAsync("/api/preferences/dashboard-charts")))["saved"]!.GetValue<bool>());

        var selection = new
        {
            enabled = new[] { "monthly-trends", "business-units", "preset-treemap", "custom-west-1" },
            custom = new[] { new { id = "custom-west-1", name = "West compliance", visual = "bullet", source = "business-unit", metricIds = new[] { "complianceRate" } } },
        };
        var saved = await Data(await admin.PutAsJsonAsync("/api/preferences/dashboard-charts", selection));
        Assert.Equal("demo.admin", saved["updatedBy"]!.GetValue<string>());

        var seen = await Data(await user.GetAsync("/api/preferences/dashboard-charts"));
        Assert.True(seen["saved"]!.GetValue<bool>());
        Assert.Equal(["monthly-trends", "business-units", "preset-treemap", "custom-west-1"], seen["enabled"]!.AsArray().Select(e => e!.GetValue<string>()));
        Assert.Equal("West compliance", seen["custom"]![0]!["name"]!.GetValue<string>());
    }

    [Fact]
    public async Task Only_administrators_can_change_the_dashboard_charts()
    {
        var user = factory.CreateAuthenticatedClient("demo.user");
        var res = await user.PutAsJsonAsync("/api/preferences/dashboard-charts", new { enabled = new[] { "monthly-trends" }, custom = Array.Empty<object>() });
        Assert.Equal(HttpStatusCode.Forbidden, res.StatusCode);
    }

    [Fact]
    public void Invalid_selections_are_rejected()
    {
        Assert.Throws<ValidationException>(() => DashboardChartService.Validate(new DashboardChartsDto { Enabled = ["<script>"] }));
        Assert.Throws<ValidationException>(() => DashboardChartService.Validate(new DashboardChartsDto
        {
            Custom = [new DashboardCustomChartDto { Id = "custom-a", Name = "A", Visual = "bar", Source = "weather", MetricIds = ["x"] }],
        }));
        Assert.Throws<ValidationException>(() => DashboardChartService.Validate(new DashboardChartsDto
        {
            Custom = [new DashboardCustomChartDto { Id = "bad id", Name = "A", Visual = "bar", Source = "trend", MetricIds = ["x"] }],
        }));
        var ok = DashboardChartService.Validate(new DashboardChartsDto { Enabled = ["a", "a", " b "] });
        Assert.Equal(["a", "b"], ok.Enabled);
    }
}
