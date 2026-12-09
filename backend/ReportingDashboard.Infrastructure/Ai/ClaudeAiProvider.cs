using System.Text;
using System.Text.Json;
using Anthropic;
using Anthropic.Models.Beta.Messages;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using ReportingDashboard.Application.Ai;
using ReportingDashboard.Application.Reports;

namespace ReportingDashboard.Infrastructure.Ai;

public class AiOptions
{
    public const string SectionName = "Ai";
    /// <summary>auto (Claude when a key is present, else demo) | claude | demo</summary>
    public string Provider { get; set; } = "auto";
    public string Model { get; set; } = "claude-opus-5-5";
    /// <summary>Read from configuration/user-secrets or the ANTHROPIC_API_KEY environment variable. Never sent to the browser.</summary>
    public string? ApiKey { get; set; }
    /// <summary>low | medium | high — query translation is a latency-sensitive, well-specified task.</summary>
    public string Effort { get; set; } = "low";
    public int TimeoutSeconds { get; set; } = 45;
    /// <summary>Server-side refusal fallback (re-serves a declined request on a fallback model inside the same call).</summary>
    public bool EnableRefusalFallback { get; set; } = true;
}

/// <summary>
/// Live provider backed by the Claude API through the official Anthropic C# SDK.
/// Claude only translates text into a JSON plan constrained by a schema (structured outputs); the server then validates
/// every field against report metadata. Claude never sees or writes SQL and never fabricates rows.
/// </summary>
public sealed class ClaudeAiProvider : IAiProvider
{
    private readonly AiOptions _options;
    private readonly ILogger<ClaudeAiProvider> _logger;
    private readonly AnthropicClient _client;
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    /// <summary>Server-side refusal fallback beta: a declined request is re-served by a fallback model in the same call.</summary>
    private const string FallbackBeta = "server-side-fallback-2026-07-01";

    public ClaudeAiProvider(IOptions<AiOptions> options, ILogger<ClaudeAiProvider> logger)
    {
        _options = options.Value;
        _logger = logger;
        _client = new AnthropicClient
        {
            ApiKey = _options.ApiKey,
            Timeout = TimeSpan.FromSeconds(Math.Clamp(_options.TimeoutSeconds, 5, 300)),
        };
    }

    public string Name => "claude";
    public bool IsLive => true;
    public string? Model => _options.Model;

    public async Task<AiQueryPlan> PlanQueryAsync(string userText, AiCatalogContext context, AiConversationContext? conversation, CancellationToken ct)
    {
        var parameters = new MessageCreateParams
        {
            Model = _options.Model,
            MaxTokens = 8000,
            System = new List<BetaTextBlockParam>
            {
                new() { Text = BuildPlannerSystemPrompt(context), CacheControl = new BetaCacheControlEphemeral() },
            },
            Messages =
            [
                new BetaUserMessageParam
                {
                    Content = $"Today's date is {context.Today:yyyy-MM-dd} ({context.Today:dddd}).\n\n{ConversationBlock(conversation)}User request:\n<request>\n{userText}\n</request>",
                },
            ],
            OutputConfig = new BetaOutputConfig { Effort = ParseEffort(_options.Effort), Format = new BetaJsonOutputFormat { Schema = PlanSchema() } },
            Betas = _options.EnableRefusalFallback ? [FallbackBeta] : null,
            Fallbacks = _options.EnableRefusalFallback ? (BetaFallbacksParam)new Default() : null,
        };

        var response = await _client.Beta.Messages.Create(parameters, ct);
        var text = ExtractText(response);
        var plan = JsonSerializer.Deserialize<WirePlan>(text, Json) ?? throw new InvalidOperationException("Claude returned an empty plan.");
        return plan.ToPlan();
    }

    public async Task<string?> SummarizeAsync(string reportName, IReadOnlyList<InsightItem> facts, int recordCount, CancellationToken ct)
    {
        var factLines = new StringBuilder();
        foreach (var f in facts) factLines.Append("- ").Append(f.Title).Append(": ").AppendLine(f.Detail);
        var parameters = new MessageCreateParams
        {
            Model = _options.Model,
            MaxTokens = 4000,
            System = "You write short executive summaries for an insurance operations reporting dashboard. " +
                     "Use ONLY the facts provided. Do not introduce any number, name, date or trend that is not stated in the facts. " +
                     "Write 2 to 4 plain sentences, no headings, no bullet points, no markdown. Lead with what needs attention.",
            Messages =
            [
                new BetaUserMessageParam { Content = $"Report: {reportName}\nRecords analysed: {recordCount}\n\nFacts computed from the database:\n{factLines}" },
            ],
            OutputConfig = new BetaOutputConfig { Effort = ParseEffort(_options.Effort) },
            Betas = _options.EnableRefusalFallback ? [FallbackBeta] : null,
            Fallbacks = _options.EnableRefusalFallback ? (BetaFallbacksParam)new Default() : null,
        };
        var response = await _client.Beta.Messages.Create(parameters, ct);
        return ExtractText(response);
    }

    /// <summary>The report view currently open / previous answer, so the model can resolve follow-ups like "only the major ones".</summary>
    private static string ConversationBlock(AiConversationContext? conversation)
    {
        if (conversation?.ReportId is null) return "";
        var q = conversation.Query is null ? "{}" : JsonSerializer.Serialize(new { conversation.Query.Search, conversation.Query.Filters, conversation.Query.Sort }, Json);
        return "Current report view (use it for follow-up questions that refine or summarise it; keep the same reportId and merge filters unless the user clearly asks for another report):\n"
               + $"<current_view report=\"{conversation.ReportId}\">{q}</current_view>\n\n";
    }

    private string ExtractText(BetaMessage response)
    {
        if (response.StopReason == "refusal")
        {
            _logger.LogWarning("Claude declined the request (refusal). Category: {Category}", response.StopDetails?.Category);
            throw new InvalidOperationException("The AI provider declined this request.");
        }
        if (response.StopReason == "max_tokens") throw new InvalidOperationException("The AI response was truncated.");
        var sb = new StringBuilder();
        foreach (var block in response.Content)
            if (block.TryPickText(out var t)) sb.Append(t.Text);
        var text = sb.ToString().Trim();
        if (text.Length == 0) throw new InvalidOperationException("The AI provider returned no text.");
        return text;
    }

    private static Effort ParseEffort(string? value) => value?.ToLowerInvariant() switch
    {
        "medium" => Effort.Medium,
        "high" => Effort.High,
        _ => Effort.Low,
    };

    // ------------------------------------------------------------------ prompt & schema

    public static string BuildPlannerSystemPrompt(AiCatalogContext ctx)
    {
        var sb = new StringBuilder();
        sb.AppendLine("You translate natural-language questions into a structured query plan for an insurance reporting dashboard.");
        sb.AppendLine("The plan is executed by a server that validates every field. You never write SQL and never invent data.");
        sb.AppendLine();
        sb.AppendLine("How to build the plan:");
        sb.AppendLine("- reportId: the id of the single best matching report below, or an empty string when the request does not fit any report.");
        sb.AppendLine("- filters: only use column keys of the chosen report and only operators listed for that column. Use exact option values for enum columns and exact known values for lookup columns when the user names one.");
        sb.AppendLine("- Every filter has field, operator, value, valueTo and values. Use empty strings / empty arrays for parts the operator does not need. 'between' uses value and valueTo; 'in' uses values.");
        sb.AppendLine($"- Dates: prefer these relative tokens over literal dates: {string.Join(", ", DateTokens.Supported)}. Example: next 30 days = between today and today+30. 'This month' = between startOfMonth and endOfMonth.");
        sb.AppendLine("- daysRemaining (Policy Expiration report) is a number of days from today; 'expiring within 30 days' = daysRemaining between 0 and 30.");
        sb.AppendLine("- sort: optional, use sortable column keys with direction asc or desc.");
        sb.AppendLine("- search: optional free text matched against all text columns; use it only for names the user quotes that are not a known lookup value.");
        sb.AppendLine("- analytics.type: 'groupBy' for rankings such as 'top five carriers' (set groupBy to a groupable column, metric 'sum' with metricField for a currency/number column, or metric 'count'; top = N);");
        sb.AppendLine("  'periodCompare' for comparisons such as 'compare this month and last month' (dateField = a date column, period = week|month|year);");
        sb.AppendLine("  'compareGroups' for comparisons across groups such as 'compare compliance across business units' (groupBy = businessUnit or another groupable column); otherwise 'none'.");
        sb.AppendLine("- Legacy report rules: Insurance Default = accounts in default status (ACC) past their notice period, one row per deficiency. Active Account = all accounts with status; 'active accounts' means not Inactive (accountStatus in Active, Default, Referral, Pending). Compliance = vendors; Non-Compliant when a major deficiency is not waived. Waived Deficiency = deficiency waivers. Vendor Risk = one row per active vendor. riskType High = risk class High or Elevated, or a major deficiency that is not waived. riskType Risk-free = risk class Low and no outstanding deficiency. riskType Low = every other vendor. Questions about high risk, low risk, or risk-free vendors use the vendor-risk report.");
        sb.AppendLine("- interpretation: one sentence describing, in plain language, what will be shown. Do not state any numbers or results; you have not seen the data.");
        sb.AppendLine("- confidence: high, medium or low.");
        sb.AppendLine();
        sb.AppendLine("Reports:");
        foreach (var r in ctx.Reports)
        {
            sb.AppendLine($"## {r.Id} — {r.Name}: {r.Description} (primary date column: {r.PrimaryDateColumn})");
            foreach (var c in r.Columns)
            {
                sb.Append($"  - {c.Key} ({c.Type.ToString().ToLowerInvariant()}");
                if (c.Groupable) sb.Append(", groupable");
                if (!c.Sortable) sb.Append(", not sortable");
                if (!c.Filterable) sb.Append(", not filterable");
                sb.Append($"): {c.Header}");
                if (c.Aliases.Count > 0) sb.Append($"; also called {string.Join(", ", c.Aliases)}");
                if (c.Filterable) sb.Append($"; operators: {string.Join("|", c.Operators)}");
                if (c.Options is { Count: > 0 }) sb.Append($"; options: {string.Join(" | ", c.Options)}");
                if (ctx.Lookups.TryGetValue(r.Id, out var lk) && lk.TryGetValue(c.Key, out var values) && values.Count is > 0 and <= 40)
                    sb.Append($"; known values: {string.Join(" | ", values)}");
                sb.AppendLine();
            }
        }
        return sb.ToString();
    }

    private static Dictionary<string, JsonElement> PlanSchema()
    {
        var filter = new
        {
            type = "object",
            additionalProperties = false,
            required = new[] { "field", "operator", "value", "valueTo", "values" },
            properties = new Dictionary<string, object>
            {
                ["field"] = new { type = "string" },
                ["operator"] = new { type = "string", @enum = new[] { "eq", "neq", "contains", "startsWith", "endsWith", "in", "gt", "gte", "lt", "lte", "between", "isEmpty", "isNotEmpty" } },
                ["value"] = new { type = "string" },
                ["valueTo"] = new { type = "string" },
                ["values"] = new { type = "array", items = new { type = "string" } },
            },
        };
        var sort = new
        {
            type = "object",
            additionalProperties = false,
            required = new[] { "field", "direction" },
            properties = new Dictionary<string, object> { ["field"] = new { type = "string" }, ["direction"] = new { type = "string", @enum = new[] { "asc", "desc" } } },
        };
        var analytics = new
        {
            type = "object",
            additionalProperties = false,
            required = new[] { "type", "groupBy", "metric", "metricField", "top", "dateField", "period" },
            properties = new Dictionary<string, object>
            {
                ["type"] = new { type = "string", @enum = new[] { "none", "groupBy", "periodCompare", "compareGroups" } },
                ["groupBy"] = new { type = "string" },
                ["metric"] = new { type = "string", @enum = new[] { "count", "sum" } },
                ["metricField"] = new { type = "string" },
                ["top"] = new { type = "integer" },
                ["dateField"] = new { type = "string" },
                ["period"] = new { type = "string", @enum = new[] { "week", "month", "year" } },
            },
        };
        return new Dictionary<string, JsonElement>
        {
            ["type"] = JsonSerializer.SerializeToElement("object"),
            ["additionalProperties"] = JsonSerializer.SerializeToElement(false),
            ["required"] = JsonSerializer.SerializeToElement(new[] { "reportId", "filters", "sort", "search", "analytics", "interpretation", "confidence" }),
            ["properties"] = JsonSerializer.SerializeToElement(new Dictionary<string, object>
            {
                ["reportId"] = new { type = "string" },
                ["filters"] = new { type = "array", items = filter },
                ["sort"] = new { type = "array", items = sort },
                ["search"] = new { type = "string" },
                ["analytics"] = analytics,
                ["interpretation"] = new { type = "string" },
                ["confidence"] = new { type = "string", @enum = new[] { "high", "medium", "low" } },
            }),
        };
    }

    private sealed class WirePlan
    {
        public string? ReportId { get; set; }
        public List<WireFilter> Filters { get; set; } = [];
        public List<SortSpec> Sort { get; set; } = [];
        public string? Search { get; set; }
        public WireAnalytics? Analytics { get; set; }
        public string? Interpretation { get; set; }
        public string? Confidence { get; set; }

        public AiQueryPlan ToPlan() => new()
        {
            ReportId = string.IsNullOrWhiteSpace(ReportId) ? null : ReportId.Trim(),
            Filters = Filters.Select(f => new FilterSpec
            {
                Field = f.Field ?? "",
                Operator = f.Operator ?? "eq",
                Value = string.IsNullOrEmpty(f.Value) ? null : f.Value,
                ValueTo = string.IsNullOrEmpty(f.ValueTo) ? null : f.ValueTo,
                Values = f.Values is { Count: > 0 } ? f.Values : null,
            }).ToList(),
            Sort = Sort,
            Search = string.IsNullOrWhiteSpace(Search) ? null : Search,
            Analytics = Analytics is null || Analytics.Type is null or "none" ? null : new AiAnalyticsSpec
            {
                Type = Analytics.Type,
                GroupBy = NullIfEmpty(Analytics.GroupBy),
                Metric = Analytics.Metric ?? "count",
                MetricField = NullIfEmpty(Analytics.MetricField),
                Top = Analytics.Top <= 0 ? 5 : Analytics.Top,
                DateField = NullIfEmpty(Analytics.DateField),
                Period = Analytics.Period ?? "month",
            },
            Interpretation = Interpretation ?? "",
            Confidence = Confidence ?? "medium",
        };

        private static string? NullIfEmpty(string? s) => string.IsNullOrWhiteSpace(s) ? null : s;
    }

    private sealed class WireFilter
    {
        public string? Field { get; set; }
        public string? Operator { get; set; }
        public string? Value { get; set; }
        public string? ValueTo { get; set; }
        public List<string>? Values { get; set; }
    }

    private sealed class WireAnalytics
    {
        public string? Type { get; set; }
        public string? GroupBy { get; set; }
        public string? Metric { get; set; }
        public string? MetricField { get; set; }
        public int Top { get; set; }
        public string? DateField { get; set; }
        public string? Period { get; set; }
    }
}

public sealed class AiProviderResolver : IAiProviderResolver
{
    public AiProviderResolver(IOptions<AiOptions> options, ClaudeAiProvider? claude, DemoAiProvider demo)
    {
        Demo = demo;
        var o = options.Value;
        var hasKey = !string.IsNullOrWhiteSpace(o.ApiKey);
        var wantClaude = o.Provider.Equals("claude", StringComparison.OrdinalIgnoreCase) || o.Provider.Equals("auto", StringComparison.OrdinalIgnoreCase);
        if (wantClaude && hasKey && claude is not null)
        {
            Primary = claude;
            Status = new AiStatusDto("live", "claude", o.Model, true, $"Live AI is enabled using {o.Model}. Results are always validated and computed by the server.");
        }
        else
        {
            Primary = demo;
            var why = o.Provider.Equals("demo", StringComparison.OrdinalIgnoreCase)
                ? "Demo mode is selected in configuration."
                : "No Anthropic API key is configured (set ANTHROPIC_API_KEY or Ai:ApiKey on the server).";
            Status = new AiStatusDto("demo", "demo", null, hasKey, $"{why} A deterministic built-in parser interprets requests; all data still comes from the database.");
        }
    }

    public IAiProvider Primary { get; }
    public IAiProvider Demo { get; }
    public AiStatusDto Status { get; }
}
