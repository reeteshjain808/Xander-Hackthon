using System.Globalization;
using System.Text.RegularExpressions;
using ReportingDashboard.Application.Common;

namespace ReportingDashboard.Application.Reports;

/// <summary>
/// Safe, structured report query. This is the ONLY query shape the engine accepts: there is no SQL anywhere.
/// Produced by the report grid UI or by the AI assistant, then validated against report metadata.
/// </summary>
public class ReportQuery
{
    public string? Search { get; set; }
    public List<FilterSpec> Filters { get; set; } = [];
    public List<SortSpec> Sort { get; set; } = [];
    public int Page { get; set; } = 1;
    public int PageSize { get; set; } = 25;
}

public class FilterSpec
{
    public string Field { get; set; } = "";
    public string Operator { get; set; } = FilterOperators.Eq;
    public string? Value { get; set; }
    public string? ValueTo { get; set; }
    public List<string>? Values { get; set; }
}

public class SortSpec
{
    public string Field { get; set; } = "";
    public string Direction { get; set; } = "asc";
}

public sealed record ValidatedFilter(ColumnDefinition Column, string Operator, object? Value, object? ValueTo, IReadOnlyList<object>? Values);
public sealed record ValidatedSort(ColumnDefinition Column, bool Descending);

public sealed class ValidatedQuery
{
    public string? Search { get; init; }
    public IReadOnlyList<ValidatedFilter> Filters { get; init; } = [];
    public IReadOnlyList<ValidatedSort> Sort { get; init; } = [];
    public int Page { get; init; } = 1;
    public int PageSize { get; init; } = 25;
}

public static class QueryLimits
{
    public const int MaxPageSize = 500;
    public const int MaxFilters = 25;
    public const int MaxSearchLength = 200;
    public const int MaxExportRows = 50_000;
}

/// <summary>
/// Resolves relative date tokens so neither the UI nor the AI has to compute dates:
/// today, today+N, today-N, startOfWeek, startOfMonth, endOfMonth, startOfLastMonth, endOfLastMonth,
/// startOfNextMonth, endOfNextMonth, startOfYear, endOfYear, startOfLastYear, endOfLastYear, or ISO yyyy-MM-dd.
/// </summary>
public static partial class DateTokens
{
    [GeneratedRegex(@"^today\s*([+-])\s*(\d{1,4})$", RegexOptions.IgnoreCase)]
    private static partial Regex OffsetRegex();

    public static readonly string[] Supported =
        ["today", "today+N", "today-N", "startOfWeek", "startOfMonth", "endOfMonth", "startOfLastMonth", "endOfLastMonth",
         "startOfNextMonth", "endOfNextMonth", "startOfYear", "endOfYear", "startOfLastYear", "endOfLastYear", "yyyy-MM-dd"];

    public static bool TryResolve(string? raw, DateTime today, out DateTime value)
    {
        value = default;
        if (string.IsNullOrWhiteSpace(raw)) return false;
        var s = raw.Trim();
        today = today.Date;
        var som = new DateTime(today.Year, today.Month, 1);
        switch (s.ToLowerInvariant())
        {
            case "today": value = today; return true;
            case "yesterday": value = today.AddDays(-1); return true;
            case "tomorrow": value = today.AddDays(1); return true;
            case "startofweek": value = today.AddDays(-(((int)today.DayOfWeek + 6) % 7)); return true;
            case "startofmonth": value = som; return true;
            case "endofmonth": value = som.AddMonths(1).AddDays(-1); return true;
            case "startoflastmonth": value = som.AddMonths(-1); return true;
            case "endoflastmonth": value = som.AddDays(-1); return true;
            case "startofnextmonth": value = som.AddMonths(1); return true;
            case "endofnextmonth": value = som.AddMonths(2).AddDays(-1); return true;
            case "startofyear": value = new DateTime(today.Year, 1, 1); return true;
            case "endofyear": value = new DateTime(today.Year, 12, 31); return true;
            case "startoflastyear": value = new DateTime(today.Year - 1, 1, 1); return true;
            case "endoflastyear": value = new DateTime(today.Year - 1, 12, 31); return true;
        }
        var m = OffsetRegex().Match(s);
        if (m.Success)
        {
            var n = int.Parse(m.Groups[2].Value, CultureInfo.InvariantCulture);
            value = today.AddDays(m.Groups[1].Value == "+" ? n : -n);
            return true;
        }
        if (DateTime.TryParseExact(s, ["yyyy-MM-dd", "yyyy-MM-ddTHH:mm:ss", "yyyy-MM-ddTHH:mm:ss.fffZ", "yyyy-MM-ddTHH:mm:ssZ", "MM/dd/yyyy", "M/d/yyyy"],
                CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out var d))
        {
            value = d.Date;
            return true;
        }
        return false;
    }
}

/// <summary>Validates a <see cref="ReportQuery"/> against report metadata. Unknown columns, operators or malformed values are rejected.</summary>
public static class QueryValidator
{
    public static (ValidatedQuery? Query, List<string> Errors) Validate(ReportMetadata meta, ReportQuery? query, DateTime today, bool allowLargePage = false)
    {
        query ??= new ReportQuery();
        var errors = new List<string>();
        var filters = new List<ValidatedFilter>();
        var sorts = new List<ValidatedSort>();

        if (query.Filters.Count > QueryLimits.MaxFilters)
            errors.Add($"A maximum of {QueryLimits.MaxFilters} filters is allowed.");

        foreach (var f in query.Filters.Take(QueryLimits.MaxFilters))
        {
            var (vf, err) = ValidateFilter(meta, f, today);
            if (err is not null) errors.Add(err);
            else if (vf is not null) filters.Add(vf);
        }

        foreach (var s in query.Sort.Take(5))
        {
            var col = meta.Column(s.Field);
            if (col is null) { errors.Add($"Unknown sort field '{s.Field}'."); continue; }
            if (!col.Sortable) { errors.Add($"Field '{col.Key}' is not sortable."); continue; }
            var dir = (s.Direction ?? "asc").Trim().ToLowerInvariant();
            if (dir is not ("asc" or "desc")) { errors.Add($"Sort direction must be 'asc' or 'desc' (got '{s.Direction}')."); continue; }
            sorts.Add(new ValidatedSort(col, dir == "desc"));
        }

        var search = query.Search?.Trim();
        if (search?.Length > QueryLimits.MaxSearchLength) errors.Add($"Search text is limited to {QueryLimits.MaxSearchLength} characters.");

        var maxPage = allowLargePage ? QueryLimits.MaxExportRows : QueryLimits.MaxPageSize;
        var pageSize = query.PageSize <= 0 ? 25 : query.PageSize;
        if (pageSize > maxPage) errors.Add($"Page size must be between 1 and {maxPage}.");
        var page = query.Page <= 0 ? 1 : query.Page;

        if (errors.Count > 0) return (null, errors);
        return (new ValidatedQuery
        {
            Search = string.IsNullOrWhiteSpace(search) ? null : search,
            Filters = filters,
            Sort = sorts,
            Page = page,
            PageSize = pageSize,
        }, errors);
    }

    public static ValidatedQuery ValidateOrThrow(ReportMetadata meta, ReportQuery? query, DateTime today, bool allowLargePage = false)
    {
        var (q, errors) = Validate(meta, query, today, allowLargePage);
        if (q is null) throw new ValidationException("The report query is invalid.", errors);
        return q;
    }

    public static (ValidatedFilter? Filter, string? Error) ValidateFilter(ReportMetadata meta, FilterSpec f, DateTime today)
    {
        var col = meta.Column(f.Field ?? "");
        if (col is null) return (null, $"Unknown filter field '{f.Field}'.");
        if (!col.Filterable) return (null, $"Field '{col.Key}' cannot be filtered.");
        var op = col.Operators.FirstOrDefault(o => string.Equals(o, f.Operator?.Trim(), StringComparison.OrdinalIgnoreCase));
        if (op is null)
            return (null, $"Operator '{f.Operator}' is not allowed for field '{col.Key}'. Allowed: {string.Join(", ", col.Operators)}.");

        if (op is FilterOperators.IsEmpty or FilterOperators.IsNotEmpty)
            return (new ValidatedFilter(col, op, null, null, null), null);

        if (op == FilterOperators.In)
        {
            var raw = (f.Values is { Count: > 0 } ? f.Values : (f.Value ?? "").Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries).ToList())
                .Take(50).ToList();
            if (raw.Count == 0) return (null, $"Operator 'in' on '{col.Key}' requires at least one value.");
            var list = new List<object>();
            foreach (var r in raw)
            {
                var (v, e) = ParseValue(col, r, today);
                if (e is not null) return (null, e);
                list.Add(v!);
            }
            return (new ValidatedFilter(col, op, null, null, list), null);
        }

        var (value, err) = ParseValue(col, f.Value, today);
        if (err is not null) return (null, err);
        object? valueTo = null;
        if (op == FilterOperators.Between)
        {
            var (vt, err2) = ParseValue(col, f.ValueTo, today);
            if (err2 is not null) return (null, err2);
            valueTo = vt;
        }
        return (new ValidatedFilter(col, op, value, valueTo, null), null);
    }

    private static (object? Value, string? Error) ParseValue(ColumnDefinition col, string? raw, DateTime today)
    {
        if (raw is null || string.IsNullOrWhiteSpace(raw)) return (null, $"A value is required for field '{col.Key}'.");
        raw = raw.Trim();
        if (raw.Length > 200) return (null, $"Value for '{col.Key}' is too long.");
        switch (col.Type)
        {
            case ColumnType.String:
                return (raw, null);
            case ColumnType.Enum:
                var match = col.Options?.FirstOrDefault(o => string.Equals(o, raw, StringComparison.OrdinalIgnoreCase));
                return match is null
                    ? (null, $"'{raw}' is not a valid value for '{col.Key}'. Allowed: {string.Join(", ", col.Options ?? [])}.")
                    : (match, null);
            case ColumnType.Number:
            case ColumnType.Currency:
                var cleaned = raw.Replace("$", "").Replace(",", "").Trim();
                if (cleaned.EndsWith('k') || cleaned.EndsWith('K'))
                {
                    if (decimal.TryParse(cleaned[..^1], NumberStyles.Number, CultureInfo.InvariantCulture, out var k)) return (k * 1000m, null);
                }
                return decimal.TryParse(cleaned, NumberStyles.Number, CultureInfo.InvariantCulture, out var d)
                    ? (d, null)
                    : (null, $"'{raw}' is not a valid number for '{col.Key}'.");
            case ColumnType.Date:
                return DateTokens.TryResolve(raw, today, out var date)
                    ? (date, null)
                    : (null, $"'{raw}' is not a valid date for '{col.Key}'. Use yyyy-MM-dd or a token such as today+30 or startOfMonth.");
            default:
                return (null, $"Unsupported column type for '{col.Key}'.");
        }
    }
}
