using System.Globalization;
using System.Text.RegularExpressions;
using ReportingDashboard.Application.Reports;
using ReportingDashboard.Domain.Entities;

namespace ReportingDashboard.Application.Ai;

/// <summary>
/// Deterministic, rule-based natural-language-to-query translator used in DEMO MODE (no API key) and as a fallback
/// when the live provider fails. It only emits fields/operators/values that exist in report metadata or lookups.
/// </summary>
public static partial class DemoQueryParser
{
    private static readonly Dictionary<string, string> NumberWords = new()
    {
        ["one"] = "1", ["two"] = "2", ["three"] = "3", ["four"] = "4", ["five"] = "5", ["six"] = "6", ["seven"] = "7",
        ["eight"] = "8", ["nine"] = "9", ["ten"] = "10", ["fifteen"] = "15", ["twenty"] = "20", ["thirty"] = "30",
        ["forty-five"] = "45", ["forty five"] = "45", ["sixty"] = "60", ["ninety"] = "90",
    };

    public static AiQueryPlan Parse(string userText, AiCatalogContext ctx, string? forcedReportId = null, AiConversationContext? conversation = null)
    {
        var text = Normalize(userText);
        var plan = new AiQueryPlan();
        var notes = new List<string>();

        // ---------- 1. pick the report (or continue the previous one for follow-up questions) ----------
        var report = forcedReportId is not null
            ? ctx.Reports.FirstOrDefault(r => r.Id.Equals(forcedReportId, StringComparison.OrdinalIgnoreCase))
            : ChooseReport(text, ctx, out _);
        var previous = conversation?.ReportId is { } pid ? ctx.Reports.FirstOrDefault(r => r.Id == pid) : null;
        if (previous is not null && (report is null || (report.Id == previous.Id && FollowUpRegex().IsMatch(text))))
        {
            report = previous;
            plan.IsFollowUp = true;
            notes.Add("refining your previous request");
        }
        var isCompareGroups = CompareGroupsRegex().IsMatch(text);
        var isCompare = !isCompareGroups && CompareRegex().IsMatch(text);
        if (report is null && (isCompare || isCompareGroups || IsAnalysisRequest(text)))
            report = ctx.Reports.First(r => r.Id == ReportCatalog.Compliance);
        if (report is null)
        {
            plan.Confidence = "low";
            plan.Interpretation = "I couldn't tell which report you mean. Try mentioning insurance defaults, active accounts, compliance / vendors, waived deficiencies, or vendor risk.";
            return plan;
        }
        plan.ReportId = report.Id;
        var consumed = text;

        // ---------- 2. analytics intents ----------
        if (isCompareGroups)
        {
            var groupCol = FindGroupColumn(report, text) is { Key: "businessUnit" or "masterBusinessUnit" or "vendorType" or "customerName" } g ? g : report.Column("businessUnit")!;
            plan.Analytics = new AiAnalyticsSpec { Type = "compareGroups", GroupBy = groupCol.Key };
            notes.Add($"comparing across {Plural(groupCol.Header)}");
            consumed = Regex.Replace(consumed, @"\b(business units?|master business units?|regions?)\b", " ");
        }
        else if (isCompare)
        {
            var period = text.Contains("week") ? "week" : text.Contains("year") ? "year" : "month";
            var dateField = PickDateColumn(report, text);
            plan.Analytics = new AiAnalyticsSpec { Type = "periodCompare", DateField = dateField, Period = period, Metric = "count" };
            var (from, to) = period switch { "week" => ("today-13", "today"), "year" => ("startOfLastYear", "endOfYear"), _ => ("startOfLastMonth", "endOfMonth") };
            plan.Filters.Add(new FilterSpec { Field = dateField, Operator = FilterOperators.Between, Value = from, ValueTo = to });
            notes.Add($"comparing this {period} with last {period} on {report.Column(dateField)!.Header}");
        }
        else
        {
            var top = TopRegex().Match(text);
            var byGroup = ByGroupRegex().Match(text);
            var wantsRanking = top.Success || byGroup.Success || HighestVolumeRegex().IsMatch(text) || text.Contains("breakdown") || text.Contains("ranking");
            if (wantsRanking)
            {
                var groupCol = FindGroupColumn(report, byGroup.Success ? byGroup.Value : text);
                if (groupCol is not null)
                {
                    var n = top.Success && int.TryParse(top.Groups[1].Value, out var tn) ? tn : byGroup.Success ? 15 : 5;
                    var metric = PickRankingMetric(report, text);
                    plan.Analytics = new AiAnalyticsSpec
                    {
                        Type = "groupBy", GroupBy = groupCol.Key, Top = Math.Clamp(n, 1, 25),
                        Metric = metric is null ? "count" : "sum", MetricField = metric?.Key,
                    };
                    notes.Add(byGroup.Success && !top.Success
                        ? $"broken down by {groupCol.Header.ToLowerInvariant()}"
                        : $"ranking the top {Math.Clamp(n, 1, 25)} {Plural(groupCol.Header)} by {(metric is null ? "record count" : metric.Header.ToLowerInvariant())}");
                    consumed = consumed.Replace(groupCol.Header.ToLowerInvariant(), " ");
                    if (byGroup.Success) consumed = consumed.Replace(byGroup.Value, " ");
                }
            }
        }

        // ---------- 3. filters ----------
        consumed = ApplyLookupFilters(report, consumed, ctx, plan);
        consumed = ApplyEnumFilters(report, consumed, plan);
        if (!isCompare) ApplyDateFilters(report, consumed, plan);
        ApplyNumericFilters(report, consumed, plan);
        ApplySort(report, consumed, plan);

        var quoted = QuotedRegex().Match(userText);
        if (quoted.Success) plan.Search = quoted.Groups[1].Value.Trim();

        // Follow-ups keep the previous view and override filters on the same fields.
        if (plan.IsFollowUp && conversation?.Query is { } prevQuery)
        {
            var newFields = plan.Filters.Select(f => f.Field).ToHashSet(StringComparer.OrdinalIgnoreCase);
            plan.Filters = prevQuery.Filters.Where(f => !newFields.Contains(f.Field)).Concat(plan.Filters).ToList();
            if (plan.Sort.Count == 0) plan.Sort = prevQuery.Sort;
            plan.Search ??= prevQuery.Search;
        }

        plan.Confidence = forcedReportId is not null || plan.IsFollowUp || ScoreReport(text, report) >= 2 ? "high" : "medium";
        plan.Interpretation = Describe(report, plan, notes);
        return plan;
    }

    /// <summary>"Summarize / analyse / give an overview of ..." requests.</summary>
    public static bool IsAnalysisRequest(string text) => AnalysisRegex().IsMatch(Normalize(text));

    /// <summary>"this report", "the current report", "what I'm looking at".</summary>
    public static bool RefersToCurrent(string text) => CurrentRegex().IsMatch(Normalize(text));

    // ------------------------------------------------------------ report selection

    public static ReportMetadata? ChooseReport(string normalizedText, AiCatalogContext ctx, out int score)
    {
        var text = normalizedText;
        ReportMetadata? best = null;
        score = 0;
        foreach (var r in ctx.Reports)
        {
            var s = ScoreReport(text, r);
            if (s > score) { score = s; best = r; }
        }

        // Domain disambiguation (order matters: "waived deficiencies" is a waiver question, not compliance).
        // Risk phrases are checked before the general vendor/compliance rule so "high risk vendors" opens Vendor Risk.
        if (Regex.IsMatch(text, @"\brisk[-\s]?free\b|\b(high|low)[-\s]?risk\b|\brisk (analysis|type|class)\b|\bvendor risk\b"))
            return Pick(ctx, ReportCatalog.VendorRisk, ref score);
        if (Regex.IsMatch(text, @"\bwaiv\w*")) return Pick(ctx, ReportCatalog.WaivedDeficiencies, ref score);
        if (Regex.IsMatch(text, @"\b(default|defaults|defaulted|in default)\b")) return Pick(ctx, ReportCatalog.InsuranceDefault, ref score);
        if (Regex.IsMatch(text, @"\b(vendors?|coi|certificates?|compliance|compliant|non-compliant|subcontractors?|deficienc\w*|out of compliance)\b"))
            return Pick(ctx, ReportCatalog.Compliance, ref score);
        if (Regex.IsMatch(text, @"\b(accounts?|activations?|activated|inactive|referrals?|pending)\b")) return Pick(ctx, ReportCatalog.ActiveAccounts, ref score);
        return best;
    }

    private static ReportMetadata Pick(AiCatalogContext ctx, string id, ref int score)
    {
        score = Math.Max(score, 2);
        return ctx.Reports.First(r => r.Id == id);
    }

    private static int ScoreReport(string text, ReportMetadata r)
    {
        var s = 0;
        foreach (var k in r.Keywords)
            if (Regex.IsMatch(text, $@"\b{Regex.Escape(k)}\b")) s += k.Contains(' ') ? 3 : 2;
        if (text.Contains(r.Name.ToLowerInvariant())) s += 5;
        return s;
    }

    // ------------------------------------------------------------ filters

    private static readonly string[] IgnoredLookupColumns = ["state", "city", "producerState", "insuredName", "vendorName", "customerName"];

    private static string ApplyLookupFilters(ReportMetadata report, string text, AiCatalogContext ctx, AiQueryPlan plan)
    {
        if (!ctx.Lookups.TryGetValue(report.Id, out var lookups)) return text;
        // Prefer the most specific (longest) value across all lookup columns.
        var candidates = lookups
            .Where(kv => !IgnoredLookupColumns.Contains(kv.Key))
            .SelectMany(kv => kv.Value.Select(v => (Column: kv.Key, Value: v)))
            .OrderByDescending(c => c.Value.Length)
            .ToList();
        var used = new HashSet<string>();
        foreach (var (column, value) in candidates)
        {
            if (used.Contains(column)) continue;
            foreach (var form in MatchForms(value))
            {
                if (!Regex.IsMatch(text, $@"\b{Regex.Escape(form)}\b")) continue;
                plan.Filters.Add(new FilterSpec { Field = column, Operator = FilterOperators.Eq, Value = value });
                used.Add(column);
                text = Regex.Replace(text, $@"\b{Regex.Escape(form)}\b", " ");
                break;
            }
        }
        return text;
    }

    private static readonly string[] Suffixes = [" insurance company", " insurance", " group", " company", " co", " inc", " llc", " region", " mutual"];

    private static IEnumerable<string> MatchForms(string value)
    {
        var v = value.ToLowerInvariant();
        yield return v;
        foreach (var s in Suffixes)
            if (v.EndsWith(s) && v.Length - s.Length >= 5) yield return v[..^s.Length];
    }

    private static string ApplyEnumFilters(ReportMetadata report, string text, AiQueryPlan plan)
    {
        // Semantic shortcuts first.
        if (report.Id == ReportCatalog.ActiveAccounts && Regex.IsMatch(text, @"(?<!in)\bactive\b") && !Regex.IsMatch(text, @"\bactive status\b|\bstatus active\b"))
        {
            plan.Filters.Add(new FilterSpec { Field = "accountStatus", Operator = FilterOperators.In, Values = ["Active", "Default", "Referral", "Pending"] });
            text = Regex.Replace(text, @"\bactive\b", " ");
        }
        if (report.Column("referralStatus") is not null && Regex.IsMatch(text, @"\b(open|pending|outstanding)\b"))
        {
            plan.Filters.Add(new FilterSpec { Field = "referralStatus", Operator = FilterOperators.In, Values = ["New", "In Progress", "On Hold"] });
            text = Regex.Replace(text, @"\b(open|pending|outstanding)\b", " ");
        }
        if (report.Column("coiStatus") is not null && Regex.IsMatch(text, @"\b(missing|no) (certificates?|cois?)\b"))
        {
            plan.Filters.Add(new FilterSpec { Field = "coiStatus", Operator = FilterOperators.Eq, Value = "Missing" });
            text = Regex.Replace(text, @"\b(missing|no) (certificates?|cois?)\b", " ");
        }
        if (report.Column("riskType") is not null)
        {
            if (Regex.IsMatch(text, @"\brisk[-\s]?free\b"))
            {
                plan.Filters.Add(new FilterSpec { Field = "riskType", Operator = FilterOperators.Eq, Value = RiskTypes.Free });
                text = Regex.Replace(text, @"\brisk[-\s]?free\b", " ");
            }
            else if (Regex.IsMatch(text, @"\bhigh[-\s]?risk\b"))
            {
                plan.Filters.Add(new FilterSpec { Field = "riskType", Operator = FilterOperators.Eq, Value = RiskTypes.High });
                text = Regex.Replace(text, @"\bhigh[-\s]?risk\b", " ");
            }
            else if (Regex.IsMatch(text, @"\blow[-\s]?risk\b"))
            {
                plan.Filters.Add(new FilterSpec { Field = "riskType", Operator = FilterOperators.Eq, Value = RiskTypes.Low });
                text = Regex.Replace(text, @"\blow[-\s]?risk\b", " ");
            }
        }
        if (report.Column("riskCategory") is not null && Regex.IsMatch(text, @"\bhigh[- ]risk\b") && !Regex.IsMatch(text, @"\bcritical\b"))
        {
            plan.Filters.Add(new FilterSpec { Field = "riskCategory", Operator = FilterOperators.In, Values = ["High", "Critical"] });
            text = Regex.Replace(text, @"\bhigh[- ]risk\b", " ");
        }

        var matches = new Dictionary<string, List<string>>();
        var options = report.Columns.Where(c => c.Type == ColumnType.Enum && c.Options is not null && plan.Filters.All(f => f.Field != c.Key))
            .SelectMany(c => c.Options!.Select(o => (Column: c, Option: o)))
            .OrderByDescending(x => x.Option.Length);
        foreach (var (column, option) in options)
        {
            var pattern = $@"(?<![\w-]){Regex.Escape(option.ToLowerInvariant())}(?![\w-])";
            if (!Regex.IsMatch(text, pattern)) continue;
            // An option word claimed by an earlier (longer) match is not reused.
            if (!matches.TryGetValue(column.Key, out var list)) matches[column.Key] = list = [];
            list.Add(option);
            text = Regex.Replace(text, pattern, " ");
        }
        foreach (var (key, values) in matches)
        {
            plan.Filters.Add(values.Count == 1
                ? new FilterSpec { Field = key, Operator = FilterOperators.Eq, Value = values[0] }
                : new FilterSpec { Field = key, Operator = FilterOperators.In, Values = values });
        }
        return text;
    }

    private static void ApplyDateFilters(ReportMetadata report, string text, AiQueryPlan plan)
    {
        var dateCol = PickDateColumn(report, text);
        var daysUntil = report.Columns.FirstOrDefault(c => c.DaysUntilColumn == dateCol);
        void Range(string from, string to)
        {
            if (daysUntil is not null && TryDays(from, out var a) && TryDays(to, out var b) && a >= 0)
                plan.Filters.Add(new FilterSpec { Field = daysUntil.Key, Operator = FilterOperators.Between, Value = a.ToString(CultureInfo.InvariantCulture), ValueTo = b.ToString(CultureInfo.InvariantCulture) });
            else
                plan.Filters.Add(new FilterSpec { Field = dateCol, Operator = FilterOperators.Between, Value = from, ValueTo = to });
        }

        var older = Regex.Match(text, @"\b(?:older than|more than|over|at least)\s+(\d{1,4})\s+days\b");
        var daysSince = report.Columns.FirstOrDefault(c => c.DaysSinceColumn is not null);
        if (older.Success && daysSince is not null)
        {
            plan.Filters.Add(new FilterSpec { Field = daysSince.Key, Operator = FilterOperators.Gte, Value = older.Groups[1].Value });
            return;
        }

        var within = WithinDaysRegex().Match(text);
        if (within.Success) { Range("today", $"today+{within.Groups[1].Value}"); return; }
        var pastDays = PastDaysRegex().Match(text);
        if (pastDays.Success) { Range($"today-{pastDays.Groups[1].Value}", "today"); return; }
        if (Regex.IsMatch(text, @"\b(already expired|overdue|lapsed|past due)\b"))
        {
            plan.Filters.Add(new FilterSpec { Field = dateCol, Operator = FilterOperators.Lt, Value = "today" });
            return;
        }
        if (text.Contains("next month")) { Range("startOfNextMonth", "endOfNextMonth"); return; }
        if (text.Contains("last month") || text.Contains("previous month")) { Range("startOfLastMonth", "endOfLastMonth"); return; }
        if (text.Contains("this month") || text.Contains("current month")) { Range("startOfMonth", "endOfMonth"); return; }
        if (text.Contains("this week")) { Range("startOfWeek", "today+6"); return; }
        if (text.Contains("last year")) { Range("startOfLastYear", "endOfLastYear"); return; }
        if (text.Contains("this year") || text.Contains("year to date") || text.Contains("ytd")) { Range("startOfYear", "endOfYear"); return; }
        if (Regex.IsMatch(text, @"\btoday\b")) { Range("today", "today"); return; }
        if (Regex.IsMatch(text, @"\b(expiring soon|upcoming)\b")) Range("today", "today+30");
    }

    private static bool TryDays(string token, out int days)
    {
        days = 0;
        if (token == "today") return true;
        var m = Regex.Match(token, @"^today([+-])(\d+)$");
        if (!m.Success) return false;
        days = int.Parse(m.Groups[2].Value, CultureInfo.InvariantCulture) * (m.Groups[1].Value == "-" ? -1 : 1);
        return true;
    }

    private static string PickDateColumn(ReportMetadata report, string text)
    {
        string? Has(string key) => report.Column(key)?.Key;
        if (Regex.IsMatch(text, @"\b(expir\w*|renew\w*|lapse\w*)\b"))
            return Has("certificateExpiration") ?? Has("expirationDate") ?? report.Columns.FirstOrDefault(c => c.Type == ColumnType.Date && c.Key.Contains("xpiration"))?.Key ?? report.PrimaryDateColumn;
        if (Regex.IsMatch(text, @"\b(activat\w*)\b")) return Has("activationDate") ?? report.PrimaryDateColumn;
        if (Regex.IsMatch(text, @"\b(defaulted|default date|went into default)\b")) return Has("defaultDate") ?? report.PrimaryDateColumn;
        if (Regex.IsMatch(text, @"\b(added|granted)\b")) return Has("addedDate") ?? report.PrimaryDateColumn;
        if (Regex.IsMatch(text, @"\b(issued|issue|written)\b")) return Has("issueDate") ?? report.PrimaryDateColumn;
        if (Regex.IsMatch(text, @"\b(effective|starting|start)\b")) return Has("effectiveDate") ?? report.PrimaryDateColumn;
        if (Regex.IsMatch(text, @"\b(completed|closed|completion)\b") && Has("completionDate") is { } cd) return cd;
        if (Regex.IsMatch(text, @"\b(reviewed|review)\b")) return Has("lastReviewedDate") ?? report.PrimaryDateColumn;
        if (Regex.IsMatch(text, @"\b(created|opened|new)\b")) return Has("createdDate") ?? Has("referralDate") ?? report.PrimaryDateColumn;
        return report.PrimaryDateColumn;
    }

    private static void ApplyNumericFilters(ReportMetadata report, string text, AiQueryPlan plan)
    {
        foreach (var col in report.Columns.Where(c => c.Type is ColumnType.Currency or ColumnType.Number && c.Filterable))
        {
            var names = new[] { col.Header.ToLowerInvariant(), col.Key.ToLowerInvariant() }.Concat(col.Aliases.Select(a => a.ToLowerInvariant())).Distinct();
            foreach (var name in names)
            {
                var stem = name.EndsWith("ies") ? name[..^3] : name.TrimEnd('s');
                var m1 = Regex.Match(text, $@"\b{Regex.Escape(stem)}\w*\s+(?:of\s+|is\s+)?(over|above|greater than|more than|exceeding|at least|under|below|less than|at most)\s+\$?([\d,]+(?:\.\d+)?k?)");
                var m2 = Regex.Match(text, $@"\b(over|above|greater than|more than|at least|under|below|less than|fewer than|at most)\s+\$?([\d,]+(?:\.\d+)?k?)\s+{Regex.Escape(stem)}");
                var m = m1.Success ? m1 : m2;
                if (!m.Success) continue;
                var op = m.Groups[1].Value switch
                {
                    "over" or "above" or "greater than" or "more than" or "exceeding" => FilterOperators.Gt,
                    "at least" => FilterOperators.Gte,
                    "at most" => FilterOperators.Lte,
                    _ => FilterOperators.Lt,
                };
                plan.Filters.Add(new FilterSpec { Field = col.Key, Operator = op, Value = m.Groups[2].Value.Replace(",", "") });
                break;
            }
        }
    }

    private static void ApplySort(ReportMetadata report, string text, AiQueryPlan plan)
    {
        var currency = report.Columns.FirstOrDefault(c => c.Type == ColumnType.Currency);
        if (currency is not null && Regex.IsMatch(text, @"\b(highest|largest|biggest|top) (premium|premiums|amount)\b"))
            plan.Sort.Add(new SortSpec { Field = currency.Key, Direction = "desc" });
        else if (currency is not null && Regex.IsMatch(text, @"\b(lowest|smallest) (premium|premiums|amount)\b"))
            plan.Sort.Add(new SortSpec { Field = currency.Key, Direction = "asc" });
        else if (report.Column("deficiencyCount") is not null && Regex.IsMatch(text, @"\bmost deficienc"))
            plan.Sort.Add(new SortSpec { Field = "deficiencyCount", Direction = "desc" });
        else if (report.Column("totalRecords") is not null && Regex.IsMatch(text, @"\b(most records|highest record|largest record|record volume)"))
            plan.Sort.Add(new SortSpec { Field = "totalRecords", Direction = "desc" });
        else if (Regex.IsMatch(text, @"\b(soonest|earliest|oldest)\b"))
            plan.Sort.Add(new SortSpec { Field = PickDateColumn(report, text), Direction = "asc" });
        else if (Regex.IsMatch(text, @"\b(latest|newest|most recent|recent)\b"))
            plan.Sort.Add(new SortSpec { Field = PickDateColumn(report, text), Direction = "desc" });
    }

    private static ColumnDefinition? FindGroupColumn(ReportMetadata report, string text)
    {
        var groupables = report.Columns.Where(c => c.Groupable).ToList();
        foreach (var col in groupables.OrderByDescending(c => c.Header.Length))
        {
            var names = new[] { col.Header }.Concat(col.Aliases).Select(n => n.ToLowerInvariant());
            foreach (var n in names.OrderByDescending(n => n.Length))
            {
                var stem = n.EndsWith("ies") ? n[..^3] : n.TrimEnd('s');
                if (stem.Length >= 2 && Regex.IsMatch(text, $@"\b{Regex.Escape(stem)}(s|es|ies|y)?\b")) return col;
            }
        }
        return null;
    }

    private static ColumnDefinition? PickRankingMetric(ReportMetadata report, string text)
    {
        if (Regex.IsMatch(text, @"\b(count|number of|how many|most policies|most accounts)\b")) return null;
        if (report.Column("totalRecords") is { } tr && Regex.IsMatch(text, @"\b(record|records|volume)\b")) return tr;
        if (report.Column("deficiencyCount") is { } dc && Regex.IsMatch(text, @"\bdeficienc")) return dc;
        // Sum a money column only when the user asks about amounts; otherwise rank by record count.
        return Regex.IsMatch(text, @"\b(amount|amounts|required|premium|value|dollars?|limits?)\b")
            ? report.Columns.FirstOrDefault(c => c.Type == ColumnType.Currency)
            : null;
    }

    // ------------------------------------------------------------ helpers

    public static string Normalize(string input)
    {
        var t = (input ?? "").ToLowerInvariant().Trim();
        t = Regex.Replace(t, @"[“”""']", " ");
        t = Regex.Replace(t, @"\bnon[\s-]?compliant\b", "non-compliant");
        t = Regex.Replace(t, @"\bpartially[\s-]compliant\b", "partially compliant");
        t = Regex.Replace(t, @"\bin[\s-]progress\b", "in progress");
        t = Regex.Replace(t, @"\bon[\s-]hold\b", "on hold");
        foreach (var (w, n) in NumberWords) t = Regex.Replace(t, $@"\b{w}\b", n);
        t = Regex.Replace(t, @"[?!.;:]+(\s|$)", " ");
        t = Regex.Replace(t, @"\s+", " ").Trim();
        return t;
    }

    private static string Plural(string header)
    {
        var h = header.ToLowerInvariant();
        return h.EndsWith('y') ? h[..^1] + "ies" : h.EndsWith('s') ? h : h + "s";
    }

    public static string Describe(ReportMetadata report, AiQueryPlan plan, IEnumerable<string>? notes = null)
    {
        var parts = new List<string>();
        foreach (var f in plan.Filters)
        {
            var col = report.Column(f.Field);
            if (col is null) continue;
            var value = f.Operator switch
            {
                FilterOperators.Between => $"between {Friendly(f.Value)} and {Friendly(f.ValueTo)}",
                FilterOperators.In => "is one of " + string.Join(", ", f.Values ?? []),
                FilterOperators.Gt => $"> {f.Value}",
                FilterOperators.Gte => $">= {f.Value}",
                FilterOperators.Lt => $"before/below {Friendly(f.Value)}",
                FilterOperators.Lte => $"<= {Friendly(f.Value)}",
                FilterOperators.Contains => $"contains \"{f.Value}\"",
                FilterOperators.Neq => $"is not {f.Value}",
                _ => $"is {Friendly(f.Value)}",
            };
            parts.Add($"{col.Header} {value}");
        }
        var sb = $"{report.Name}";
        sb += parts.Count > 0 ? " where " + string.Join(" and ", parts) : " (all records)";
        if (!string.IsNullOrEmpty(plan.Search)) sb += $", matching \"{plan.Search}\"";
        if (plan.Sort.Count > 0)
        {
            var s = plan.Sort[0];
            sb += $", sorted by {report.Column(s.Field)?.Header ?? s.Field} {(s.Direction == "desc" ? "descending" : "ascending")}";
        }
        var n = notes?.ToList() ?? [];
        if (n.Count > 0) sb += "; " + string.Join("; ", n);
        return sb + ".";
    }

    private static string Friendly(string? token) => token switch
    {
        null => "",
        "today" => "today",
        "startOfMonth" => "the start of this month",
        "endOfMonth" => "the end of this month",
        "startOfLastMonth" => "the start of last month",
        "endOfLastMonth" => "the end of last month",
        "startOfNextMonth" => "the start of next month",
        "endOfNextMonth" => "the end of next month",
        "startOfYear" => "the start of this year",
        "endOfYear" => "the end of this year",
        "startOfLastYear" => "the start of last year",
        "endOfLastYear" => "the end of last year",
        "startOfWeek" => "the start of this week",
        _ when token.StartsWith("today+") => $"{token[6..]} days from today",
        _ when token.StartsWith("today-") => $"{token[6..]} days ago",
        _ => token,
    };

    [GeneratedRegex(@"\bcompar\w*\b|\bvs\.?\b|\bversus\b|\bmonth over month\b|\bweek over week\b|\byear over year\b")]
    private static partial Regex CompareRegex();

    [GeneratedRegex(@"\b(across|between|among)\s+(the\s+)?(business units?|master business units?|regions?|vendor types?|customers?)\b|\b(business unit|bu)\s+comparison\b")]
    private static partial Regex CompareGroupsRegex();

    [GeneratedRegex(@"\bby\s+(business unit|master business unit|region|insurance type|carrier|insurance carrier|insured|customer|vendor type|category|deficiency category|producer|reason code|status|vendor)\b")]
    private static partial Regex ByGroupRegex();

    [GeneratedRegex(@"\b(summari[sz]e|summary|analy[sz]e|analysis|overview|explain|key findings|insights?)\b")]
    private static partial Regex AnalysisRegex();

    [GeneratedRegex(@"\b(this|current|currently|opened|open)\s+(report|view|page|screen|data)\b|\bwhat i.?m (looking at|viewing)\b")]
    private static partial Regex CurrentRegex();

    [GeneratedRegex(@"^(and|also|now|only|just|what about|how about|then|filter|narrow|those|these|them|of those|of these)\b|\b(only|just)\s+(the|those|these)\b")]
    private static partial Regex FollowUpRegex();

    [GeneratedRegex(@"\btop\s*(\d{1,2})?\b")]
    private static partial Regex TopRegex();

    [GeneratedRegex(@"\b(which|what)\b.*\b(highest|most|largest|biggest)\b|\bhighest record volume\b|\bby (volume|count)\b")]
    private static partial Regex HighestVolumeRegex();

    [GeneratedRegex(@"\b(?:next|within|in)\s+(?:the\s+next\s+)?(\d{1,3})\s+days")]
    private static partial Regex WithinDaysRegex();

    [GeneratedRegex(@"(?:last|past|previous)\s+(\d{1,3})\s+days")]
    private static partial Regex PastDaysRegex();

    [GeneratedRegex("\"([^\"]{2,80})\"")]
    private static partial Regex QuotedRegex();
}
