using System.Text.Json.Serialization;

namespace ReportingDashboard.Application.Reports;

[JsonConverter(typeof(JsonStringEnumConverter))]
public enum ColumnType { String, Enum, Number, Currency, Date }

/// <summary>Whitelisted filter operators. AI output and client requests are validated against these.</summary>
public static class FilterOperators
{
    public const string Eq = "eq", Neq = "neq", Contains = "contains", StartsWith = "startsWith", EndsWith = "endsWith",
        In = "in", Gt = "gt", Gte = "gte", Lt = "lt", Lte = "lte", Between = "between", IsEmpty = "isEmpty", IsNotEmpty = "isNotEmpty";

    public static IReadOnlyList<string> For(ColumnType type, bool nullable) => type switch
    {
        ColumnType.String => [Eq, Neq, Contains, StartsWith, EndsWith, In, IsEmpty, IsNotEmpty],
        ColumnType.Enum => [Eq, Neq, In],
        ColumnType.Number or ColumnType.Currency => [Eq, Neq, Gt, Gte, Lt, Lte, Between],
        ColumnType.Date => nullable ? [Eq, Gt, Gte, Lt, Lte, Between, IsEmpty, IsNotEmpty] : [Eq, Gt, Gte, Lt, Lte, Between],
        _ => [Eq],
    };
}

public class ColumnDefinition
{
    public required string Key { get; init; }
    public required string Header { get; init; }
    public ColumnType Type { get; init; } = ColumnType.String;
    public int DefaultWidth { get; init; } = 160;
    public bool DefaultVisible { get; init; }
    public bool Sortable { get; init; } = true;
    public bool Filterable { get; init; } = true;
    public bool Groupable { get; init; }
    public bool Nullable { get; init; }
    /// <summary>String column whose distinct values are offered as filter suggestions (e.g. business unit, carrier).</summary>
    public bool Lookup { get; init; }
    /// <summary>Included in the global text search (false for aggregated columns).</summary>
    public bool Searchable { get; init; } = true;
    public IReadOnlyList<string>? Options { get; set; }
    public string? Description { get; init; }
    /// <summary>Alternative words users might say for this column (used by the demo NL parser and the AI prompt).</summary>
    public IReadOnlyList<string> Aliases { get; init; } = [];
    /// <summary>For computed "days until" columns: the date column the value is derived from.</summary>
    [JsonIgnore] public string? DaysUntilColumn { get; init; }
    /// <summary>For computed "days since" columns (e.g. days in default): the date column the value is derived from.</summary>
    [JsonIgnore] public string? DaysSinceColumn { get; init; }
    public bool Computed => DaysUntilColumn is not null || DaysSinceColumn is not null;
    public IReadOnlyList<string> Operators => FilterOperators.For(Type, Nullable);
}

public class ReportMetadata
{
    public required string Id { get; init; }
    public required string Name { get; init; }
    public required string Category { get; init; }
    public required string Description { get; init; }
    public required string Icon { get; init; }
    public required string PrimaryDateColumn { get; init; }
    public required string DefaultSortColumn { get; init; }
    public bool DefaultSortDescending { get; init; }
    public required IReadOnlyList<ColumnDefinition> Columns { get; init; }
    /// <summary>Words that point to this report in natural-language requests.</summary>
    public IReadOnlyList<string> Keywords { get; init; } = [];
    public IReadOnlyList<string> SampleQuestions { get; init; } = [];
    /// <summary>KPI cards shown in the report overview (computed from the filtered report rows).</summary>
    public IReadOnlyList<KpiDefinition> Kpis { get; init; } = [];
    /// <summary>Charts shown in the report overview (computed from the filtered report rows).</summary>
    public IReadOnlyList<ChartDefinition> Charts { get; init; } = [];
    /// <summary>Columns offered as quick filters in the overview: business unit, date and status.</summary>
    public string? BusinessUnitColumn { get; init; }
    public string? StatusColumn { get; init; }
    /// <summary>Plain-language description of the selection rule (documented from the legacy report).</summary>
    public string? SourceRule { get; init; }

    public ColumnDefinition? Column(string key) =>
        Columns.FirstOrDefault(c => string.Equals(c.Key, key, StringComparison.OrdinalIgnoreCase));
}

public enum KpiKind { Count, Sum, Percent, DistinctCount }

public class KpiDefinition
{
    public required string Key { get; init; }
    public required string Label { get; init; }
    public string Icon { get; init; } = "insights";
    public KpiKind Kind { get; init; } = KpiKind.Count;
    /// <summary>Numeric column for Sum; column for DistinctCount.</summary>
    public string? Column { get; init; }
    /// <summary>Extra filters for Count/Sum, or the numerator filters for Percent. Also used as the drill-down.</summary>
    public IReadOnlyList<FilterSpec> Filters { get; init; } = [];
    /// <summary>number | currency | percent</summary>
    public string Format { get; init; } = "number";
    /// <summary>neutral | good | bad | warn | info</summary>
    public string Tone { get; init; } = "neutral";
    public string? Description { get; init; }
}

public enum ChartKind { Group, Monthly, Custom }

public class ChartDefinition
{
    public required string Key { get; init; }
    public required string Title { get; init; }
    /// <summary>bar | hbar | donut | line</summary>
    public required string Type { get; init; }
    public ChartKind Kind { get; init; } = ChartKind.Group;
    /// <summary>Group column (Group) or date column (Monthly).</summary>
    public string? Column { get; init; }
    /// <summary>Sum this numeric column instead of counting rows.</summary>
    public string? MetricColumn { get; init; }
    public string MetricLabel { get; init; } = "Records";
    public int Top { get; init; } = 10;
    public int Months { get; init; } = 12;
    public string? Description { get; init; }
}

public record ReportSummaryDto(string Id, string Name, string Category, string Description, string Icon, int ColumnCount, int DefaultVisibleColumns, int TotalRecords, DateTime? LastRunAt, int RunCount);

public record FilterOptionDto(string Key, string Header, ColumnType Type, IReadOnlyList<string> Operators, IReadOnlyList<string>? Options);
