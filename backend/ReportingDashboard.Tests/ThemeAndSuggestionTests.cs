using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using ReportingDashboard.Application.Ai;
using ReportingDashboard.Application.Services;
using Xunit;

namespace ReportingDashboard.Tests;

/// <summary>Per-user theme storage and AI search suggestions.</summary>
public class ThemeAndSuggestionTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static async Task<JsonNode> Data(HttpResponseMessage res)
    {
        var body = JsonNode.Parse(await res.Content.ReadAsStringAsync())!;
        Assert.True(body["success"]!.GetValue<bool>(), body.ToJsonString());
        return body["data"]!;
    }

    private static object CustomTheme(string id, string name, string primary) => new
    {
        id, name, @base = "ocean", appearance = "dark", animation = "network", radius = 18,
        colors = new Dictionary<string, string> { ["primary"] = primary, ["background"] = "#0B1220", ["gradientStart"] = "#112233", ["gradientEnd"] = "#445566" },
        chart = new[] { "#ff0000", "#00ff00", "#0000ff" },
    };

    [Fact]
    public async Task Themes_are_saved_per_user_and_do_not_affect_other_users()
    {
        var admin = factory.CreateAuthenticatedClient("demo.admin");
        var user = factory.CreateAuthenticatedClient("demo.user");

        var fresh = await Data(await user.GetAsync("/api/preferences/theme"));
        Assert.False(fresh["saved"]!.GetValue<bool>());
        Assert.Equal("aurora", fresh["active"]!["palette"]!.GetValue<string>());

        var saved = await Data(await admin.PutAsJsonAsync("/api/preferences/theme", new
        {
            active = new { mode = "dark", palette = "custom", customId = "my-brand" },
            custom = new[] { CustomTheme("my-brand", "  My brand  ", "#AABBCC"), CustomTheme("copy", "Copy", "#123456") },
        }));
        Assert.Equal("My brand", saved["custom"]![0]!["name"]!.GetValue<string>());
        Assert.Equal("#aabbcc", saved["custom"]![0]!["colors"]!["primary"]!.GetValue<string>());

        var adminAgain = await Data(await admin.GetAsync("/api/preferences/theme"));
        Assert.True(adminAgain["saved"]!.GetValue<bool>());
        Assert.Equal("my-brand", adminAgain["active"]!["customId"]!.GetValue<string>());
        Assert.Equal(2, adminAgain["custom"]!.AsArray().Count);

        // Another user is unaffected, and saving their own theme does not touch the first user's.
        Assert.False((await Data(await user.GetAsync("/api/preferences/theme")))["saved"]!.GetValue<bool>());
        await Data(await user.PutAsJsonAsync("/api/preferences/theme", new { active = new { mode = "light", palette = "emerald" }, custom = Array.Empty<object>() }));
        Assert.Equal("emerald", (await Data(await user.GetAsync("/api/preferences/theme")))["active"]!["palette"]!.GetValue<string>());
        Assert.Equal(2, (await Data(await admin.GetAsync("/api/preferences/theme")))["custom"]!.AsArray().Count);
    }

    [Theory]
    [InlineData("primary", "red")]
    [InlineData("primary", "#12345")]
    [InlineData("primary", "#123456; background:url(x)")]
    [InlineData("evil", "#123456")]
    public async Task Rejects_invalid_colours(string key, string value)
    {
        var client = factory.CreateAuthenticatedClient("demo.manager");
        var res = await client.PutAsJsonAsync("/api/preferences/theme", new
        {
            active = new { mode = "dark", palette = "aurora" },
            custom = new[] { new { id = "t1", name = "T", @base = "aurora", appearance = "dark", animation = "aurora", radius = 14, colors = new Dictionary<string, string> { [key] = value }, chart = Array.Empty<string>() } },
        });
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
    }

    [Fact]
    public void Validation_rejects_unknown_themes_and_missing_custom_selection()
    {
        Assert.Throws<ReportingDashboard.Application.Common.ValidationException>(() => ThemePreferenceService.Validate(new ThemePreferencesDto { Active = new() { Palette = "sunset" } }));
        Assert.Throws<ReportingDashboard.Application.Common.ValidationException>(() => ThemePreferenceService.Validate(new ThemePreferencesDto { Active = new() { Palette = "custom", CustomId = "missing" } }));
        Assert.Throws<ReportingDashboard.Application.Common.ValidationException>(() => ThemePreferenceService.Validate(new ThemePreferencesDto
        {
            Custom = Enumerable.Range(0, 21).Select(i => new CustomThemeDto { Id = $"t{i}", Name = $"T{i}" }).ToList(),
        }));
        Assert.Throws<ReportingDashboard.Application.Common.ValidationException>(() => ThemePreferenceService.Validate(new ThemePreferencesDto
        {
            Custom = [new CustomThemeDto { Id = "a", Name = "A", Radius = 99 }],
        }));
    }

    /// <summary>Every curated suggestion must be understood by the query parser and pointed at its report.</summary>
    [Fact]
    public async Task Every_curated_suggestion_maps_to_its_report()
    {
        using var seeded = new SeededDb();
        var ctx = await seeded.ContextAsync();
        var misses = AiSuggestionService.Curated
            .SelectMany(c => c.Questions.Select(q => (q, c.ReportId)))
            .Where(x => !string.Equals(DemoQueryParser.Parse(x.q, ctx).ReportId, x.ReportId, StringComparison.OrdinalIgnoreCase))
            .Select(x => $"{x.q} -> {DemoQueryParser.Parse(x.q, ctx).ReportId ?? "none"} (expected {x.ReportId})")
            .ToList();
        Assert.True(misses.Count == 0, string.Join("\n", misses));
    }

    [Fact]
    public async Task Suggestions_include_curated_data_and_recent_questions_that_return_data()
    {
        var client = factory.CreateAuthenticatedClient("demo.user");
        await Data(await client.PostAsJsonAsync("/api/ai/query", new { text = "Find non-compliant vendors", source = "ai" }));

        var s = await Data(await client.GetAsync("/api/ai/suggestions"));
        var groups = s["predefined"]!.AsArray();
        Assert.Equal(5, groups.Count);
        Assert.All(groups, g => Assert.Equal(4, g!["suggestions"]!.AsArray().Count));

        var data = s["data"]!.AsArray();
        Assert.NotEmpty(data);
        foreach (var d in data)
        {
            Assert.Equal("data", d!["kind"]!.GetValue<string>());
            Assert.False(string.IsNullOrWhiteSpace(d["reason"]?.GetValue<string>()));
            // Each data suggestion, asked for real, returns rows from its report.
            var answer = await Data(await client.PostAsJsonAsync("/api/ai/query", new { text = d["text"]!.GetValue<string>(), source = "ai" }));
            Assert.Equal(d["reportId"]!.GetValue<string>(), answer["reportId"]!.GetValue<string>());
            Assert.True(answer["result"]!["total"]!.GetValue<int>() > 0, d["text"]!.GetValue<string>());
        }

        Assert.Contains(s["recent"]!.AsArray(), r => r!["text"]!.GetValue<string>() == "Find non-compliant vendors");

        var forReport = await Data(await client.GetAsync("/api/ai/suggestions?reportId=compliance"));
        Assert.Single(forReport["predefined"]!.AsArray());
        Assert.All(forReport["data"]!.AsArray(), d => Assert.Equal("compliance", d!["reportId"]!.GetValue<string>()));
        Assert.Equal(HttpStatusCode.BadRequest, (await client.GetAsync("/api/ai/suggestions?reportId=nope")).StatusCode);
    }
}
