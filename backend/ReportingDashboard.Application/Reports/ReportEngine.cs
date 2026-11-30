using System.Linq.Expressions;
using System.Reflection;
using Microsoft.EntityFrameworkCore;
using ReportingDashboard.Application.Common;

namespace ReportingDashboard.Application.Reports;

public sealed class ReportPageData
{
    public required IReadOnlyList<Dictionary<string, object?>> Rows { get; init; }
    public required int Total { get; init; }
}

public sealed class GroupResult
{
    public string Key { get; set; } = "";
    public int Count { get; set; }
    public decimal Total { get; set; }
}

public sealed class KeyValueRow
{
    public string Key { get; set; } = "";
    public decimal Value { get; set; }
}

/// <summary>Non-generic view of a report so services can work with any report uniformly.</summary>
public interface IReportDefinition
{
    ReportMetadata Metadata { get; }
    Task<ReportPageData> QueryAsync(IAppDbContext db, ValidatedQuery query, DateTime today, bool paged, CancellationToken ct);
    Task<int> CountAsync(IAppDbContext db, ValidatedQuery query, DateTime today, CancellationToken ct);
    Task<List<GroupResult>> GroupAsync(IAppDbContext db, ValidatedQuery query, DateTime today, string groupColumn, string? metricColumn, int top, CancellationToken ct);
    Task<decimal> SumAsync(IAppDbContext db, ValidatedQuery query, DateTime today, string metricColumn, CancellationToken ct);
    Task<decimal?> AverageAsync(IAppDbContext db, ValidatedQuery query, DateTime today, string metricColumn, CancellationToken ct);
    Task<int> DistinctCountAsync(IAppDbContext db, ValidatedQuery query, DateTime today, string column, CancellationToken ct);
    /// <summary>Ids (row "Id") of rows matching the query, as a composable subquery.</summary>
    IQueryable<int> FilteredIds(IAppDbContext db, ValidatedQuery query, DateTime today);
}

/// <summary>
/// A report backed by an EF Core projection into a flat row type. Filters, search and sorting are compiled into
/// LINQ expression trees over whitelisted row properties, so EF Core generates parameterised SQL. No raw SQL is ever built.
/// </summary>
public sealed class ReportDefinition<TRow> : IReportDefinition where TRow : class
{
    private readonly Func<IAppDbContext, DateTime, IQueryable<TRow>> _source;
    private readonly Action<TRow, DateTime>? _postProcess;
    private readonly IReadOnlyDictionary<string, Func<IAppDbContext, DateTime, ValidatedFilter, Expression<Func<TRow, bool>>>>? _customFilters;
    private readonly Dictionary<string, PropertyInfo> _props;
    private readonly Dictionary<string, Func<TRow, object?>> _getters;
    private readonly PropertyInfo? _idProp;

    public ReportMetadata Metadata { get; }

    /// <param name="customFilters">Per-column predicates for computed columns that cannot be filtered after projection on every provider.</param>
    public ReportDefinition(ReportMetadata metadata, Func<IAppDbContext, DateTime, IQueryable<TRow>> source, Action<TRow, DateTime>? postProcess = null,
        IReadOnlyDictionary<string, Func<IAppDbContext, DateTime, ValidatedFilter, Expression<Func<TRow, bool>>>>? customFilters = null)
    {
        Metadata = metadata;
        _source = source;
        _postProcess = postProcess;
        _customFilters = customFilters;
        _props = new Dictionary<string, PropertyInfo>(StringComparer.OrdinalIgnoreCase);
        _getters = new Dictionary<string, Func<TRow, object?>>(StringComparer.OrdinalIgnoreCase);
        foreach (var col in metadata.Columns)
        {
            var prop = typeof(TRow).GetProperty(col.Key, BindingFlags.Public | BindingFlags.Instance | BindingFlags.IgnoreCase)
                       ?? throw new InvalidOperationException($"Report '{metadata.Id}': row type {typeof(TRow).Name} has no property for column '{col.Key}'.");
            _props[col.Key] = prop;
            _getters[col.Key] = r => prop.GetValue(r);
        }
        _idProp = typeof(TRow).GetProperty("Id");
    }

    public async Task<ReportPageData> QueryAsync(IAppDbContext db, ValidatedQuery query, DateTime today, bool paged, CancellationToken ct)
    {
        var filtered = ApplyFilters(_source(db, today), query, today, db);
        var total = await filtered.CountAsync(ct);
        var ordered = ApplySort(filtered, query.Sort);
        IQueryable<TRow> pageQuery = ordered;
        if (paged) pageQuery = ordered.Skip((query.Page - 1) * query.PageSize).Take(query.PageSize);
        else pageQuery = ordered.Take(Math.Min(query.PageSize, QueryLimits.MaxExportRows));

        var rows = await pageQuery.AsNoTracking().ToListAsync(ct);
        var result = new List<Dictionary<string, object?>>(rows.Count);
        foreach (var row in rows)
        {
            _postProcess?.Invoke(row, today);
            var dict = new Dictionary<string, object?>(StringComparer.OrdinalIgnoreCase);
            if (_idProp is not null) dict["id"] = _idProp.GetValue(row);
            foreach (var col in Metadata.Columns) dict[col.Key] = _getters[col.Key](row);
            result.Add(dict);
        }
        return new ReportPageData { Rows = result, Total = total };
    }

    public Task<int> CountAsync(IAppDbContext db, ValidatedQuery query, DateTime today, CancellationToken ct) =>
        ApplyFilters(_source(db, today), query, today, db).CountAsync(ct);

    public async Task<List<GroupResult>> GroupAsync(IAppDbContext db, ValidatedQuery query, DateTime today, string groupColumn, string? metricColumn, int top, CancellationToken ct)
    {
        var groupCol = Metadata.Column(groupColumn) ?? throw new ValidationException($"Unknown group field '{groupColumn}'.");
        if (groupCol.Type is not (ColumnType.String or ColumnType.Enum))
            throw new ValidationException($"Field '{groupCol.Key}' cannot be used for grouping.");
        top = Math.Clamp(top, 1, 50);
        var filtered = ApplyFilters(_source(db, today), query, today, db);
        var p = Expression.Parameter(typeof(TRow), "r");
        var keyBody = Expression.Coalesce(Expression.Property(p, _props[groupCol.Key]), Expression.Constant("(blank)"));

        if (metricColumn is null)
        {
            var keyLambda = Expression.Lambda<Func<TRow, string>>(keyBody, p);
            return await filtered.GroupBy(keyLambda)
                .Select(g => new GroupResult { Key = g.Key, Count = g.Count() })
                .OrderByDescending(g => g.Count).ThenBy(g => g.Key)
                .Take(top).ToListAsync(ct);
        }

        var metricCol = RequireNumeric(metricColumn);
        var metricBody = Expression.Convert(Expression.Property(p, _props[metricCol.Key]), typeof(decimal));
        var kv = Expression.Lambda<Func<TRow, KeyValueRow>>(
            Expression.MemberInit(Expression.New(typeof(KeyValueRow)),
                Expression.Bind(typeof(KeyValueRow).GetProperty(nameof(KeyValueRow.Key))!, keyBody),
                Expression.Bind(typeof(KeyValueRow).GetProperty(nameof(KeyValueRow.Value))!, metricBody)), p);
        return await filtered.Select(kv).GroupBy(x => x.Key)
            .Select(g => new GroupResult { Key = g.Key, Count = g.Count(), Total = g.Sum(x => x.Value) })
            .OrderByDescending(g => g.Total).ThenBy(g => g.Key)
            .Take(top).ToListAsync(ct);
    }

    public async Task<decimal> SumAsync(IAppDbContext db, ValidatedQuery query, DateTime today, string metricColumn, CancellationToken ct)
    {
        var col = RequireNumeric(metricColumn);
        var filtered = ApplyFilters(_source(db, today), query, today, db);
        return await filtered.Select(DecimalSelector(col)).SumAsync(ct);
    }

    public async Task<decimal?> AverageAsync(IAppDbContext db, ValidatedQuery query, DateTime today, string metricColumn, CancellationToken ct)
    {
        var col = RequireNumeric(metricColumn);
        var filtered = ApplyFilters(_source(db, today), query, today, db);
        var p = Expression.Parameter(typeof(TRow), "r");
        var sel = Expression.Lambda<Func<TRow, decimal?>>(Expression.Convert(Expression.Property(p, _props[col.Key]), typeof(decimal?)), p);
        return await filtered.Select(sel).AverageAsync(ct);
    }

    public async Task<int> DistinctCountAsync(IAppDbContext db, ValidatedQuery query, DateTime today, string column, CancellationToken ct)
    {
        var col = Metadata.Column(column) ?? throw new ValidationException($"Unknown field '{column}'.");
        var p = Expression.Parameter(typeof(TRow), "r");
        var sel = Expression.Lambda<Func<TRow, string>>(Expression.Property(p, _props[col.Key]), p);
        return await ApplyFilters(_source(db, today), query, today, db).Select(sel).Distinct().CountAsync(ct);
    }

    public IQueryable<int> FilteredIds(IAppDbContext db, ValidatedQuery query, DateTime today)
    {
        if (_idProp is null) throw new InvalidOperationException($"Report '{Metadata.Id}' has no Id column.");
        var p = Expression.Parameter(typeof(TRow), "r");
        var sel = Expression.Lambda<Func<TRow, int>>(Expression.Property(p, _idProp), p);
        return ApplyFilters(_source(db, today), query, today, db).Select(sel);
    }

    private ColumnDefinition RequireNumeric(string key)
    {
        var col = Metadata.Column(key) ?? throw new ValidationException($"Unknown metric field '{key}'.");
        if (col.Type is not (ColumnType.Number or ColumnType.Currency) || col.Computed || !col.Sortable)
            throw new ValidationException($"Field '{col.Key}' is not a numeric metric.");
        return col;
    }

    private Expression<Func<TRow, decimal>> DecimalSelector(ColumnDefinition col)
    {
        var p = Expression.Parameter(typeof(TRow), "r");
        return Expression.Lambda<Func<TRow, decimal>>(Expression.Convert(Expression.Property(p, _props[col.Key]), typeof(decimal)), p);
    }

    // ---------------- expression building ----------------

    internal IQueryable<TRow> ApplyFilters(IQueryable<TRow> source, ValidatedQuery query, DateTime today, IAppDbContext db)
    {
        var p = Expression.Parameter(typeof(TRow), "r");
        Expression? body = null;

        foreach (var f in query.Filters)
        {
            var expr = _customFilters?.TryGetValue(f.Column.Key, out var custom) == true
                ? new ParameterReplacer(custom(db, today, f), p).Body
                : BuildFilter(p, RewriteComputed(f, today));
            body = body is null ? expr : Expression.AndAlso(body, expr);
        }

        if (!string.IsNullOrWhiteSpace(query.Search))
        {
            var term = query.Search.Trim().ToLowerInvariant();
            Expression? any = null;
            foreach (var col in Metadata.Columns.Where(c => c.Searchable && c.Type is ColumnType.String or ColumnType.Enum))
            {
                var e = StringCall(Expression.Property(p, _props[col.Key]), nameof(string.Contains), term);
                any = any is null ? e : Expression.OrElse(any, e);
            }
            if (any is not null) body = body is null ? any : Expression.AndAlso(body, any);
        }

        return body is null ? source : source.Where(Expression.Lambda<Func<TRow, bool>>(body, p));
    }

    /// <summary>"Days remaining" filters are rewritten to the underlying date column so they stay server-side.</summary>
    private ValidatedFilter RewriteComputed(ValidatedFilter f, DateTime today)
    {
        if (f.Column.DaysUntilColumn is { } until)
        {
            object? ToDate(object? v) => v is null ? null : today.Date.AddDays((double)Convert.ToDecimal(v));
            return new ValidatedFilter(Metadata.Column(until)!, f.Operator, ToDate(f.Value), ToDate(f.ValueTo), f.Values?.Select(v => ToDate(v)!).ToList());
        }
        if (f.Column.DaysSinceColumn is { } since)
        {
            // "more than N days since X" means X is earlier than today-N, so comparison operators flip.
            object? ToDate(object? v) => v is null ? null : today.Date.AddDays(-(double)Convert.ToDecimal(v));
            var op = f.Operator switch
            {
                FilterOperators.Gt => FilterOperators.Lt, FilterOperators.Gte => FilterOperators.Lte,
                FilterOperators.Lt => FilterOperators.Gt, FilterOperators.Lte => FilterOperators.Gte,
                _ => f.Operator,
            };
            return op == FilterOperators.Between
                ? new ValidatedFilter(Metadata.Column(since)!, op, ToDate(f.ValueTo), ToDate(f.Value), null)
                : new ValidatedFilter(Metadata.Column(since)!, op, ToDate(f.Value), ToDate(f.ValueTo), f.Values?.Select(v => ToDate(v)!).ToList());
        }
        return f;
    }

    private Expression BuildFilter(ParameterExpression p, ValidatedFilter f)
    {
        var prop = _props[f.Column.Key];
        Expression member = Expression.Property(p, prop);
        var propType = prop.PropertyType;

        switch (f.Column.Type)
        {
            case ColumnType.String:
            case ColumnType.Enum:
                return f.Operator switch
                {
                    FilterOperators.Eq when f.Column.Type == ColumnType.Enum => Expression.Equal(member, Param((string)f.Value!)),
                    FilterOperators.Neq when f.Column.Type == ColumnType.Enum => Expression.NotEqual(member, Param((string)f.Value!)),
                    FilterOperators.Eq => Expression.Equal(Lower(member), Param(((string)f.Value!).ToLowerInvariant())),
                    FilterOperators.Neq => Expression.NotEqual(Lower(member), Param(((string)f.Value!).ToLowerInvariant())),
                    FilterOperators.Contains => StringCall(member, nameof(string.Contains), ((string)f.Value!).ToLowerInvariant()),
                    FilterOperators.StartsWith => StringCall(member, nameof(string.StartsWith), ((string)f.Value!).ToLowerInvariant()),
                    FilterOperators.EndsWith => StringCall(member, nameof(string.EndsWith), ((string)f.Value!).ToLowerInvariant()),
                    FilterOperators.In => InList(f.Column.Type == ColumnType.Enum ? member : Lower(member),
                        f.Values!.Select(v => f.Column.Type == ColumnType.Enum ? (string)v : ((string)v).ToLowerInvariant()).ToList()),
                    FilterOperators.IsEmpty => Expression.OrElse(Expression.Equal(member, Expression.Constant(null, typeof(string))), Expression.Equal(member, Expression.Constant(""))),
                    FilterOperators.IsNotEmpty => Expression.AndAlso(Expression.NotEqual(member, Expression.Constant(null, typeof(string))), Expression.NotEqual(member, Expression.Constant(""))),
                    _ => throw new ValidationException($"Operator '{f.Operator}' is not supported for '{f.Column.Key}'."),
                };

            case ColumnType.Number:
            case ColumnType.Currency:
            {
                Expression V(object? v) => ParamOf(Convert.ChangeType(v, Nullable.GetUnderlyingType(propType) ?? propType)!, propType);
                return f.Operator switch
                {
                    FilterOperators.Eq => Expression.Equal(member, V(f.Value)),
                    FilterOperators.Neq => Expression.NotEqual(member, V(f.Value)),
                    FilterOperators.Gt => Expression.GreaterThan(member, V(f.Value)),
                    FilterOperators.Gte => Expression.GreaterThanOrEqual(member, V(f.Value)),
                    FilterOperators.Lt => Expression.LessThan(member, V(f.Value)),
                    FilterOperators.Lte => Expression.LessThanOrEqual(member, V(f.Value)),
                    FilterOperators.Between => Expression.AndAlso(Expression.GreaterThanOrEqual(member, V(f.Value)), Expression.LessThanOrEqual(member, V(f.ValueTo))),
                    _ => throw new ValidationException($"Operator '{f.Operator}' is not supported for '{f.Column.Key}'."),
                };
            }

            case ColumnType.Date:
            {
                // Dates are compared at day granularity: [d, d+1).
                Expression D(object? v, int addDays = 0) => ParamOf(((DateTime)v!).Date.AddDays(addDays), propType);
                if (f.Operator == FilterOperators.IsEmpty) return Expression.Equal(member, Expression.Constant(null, propType));
                if (f.Operator == FilterOperators.IsNotEmpty) return Expression.NotEqual(member, Expression.Constant(null, propType));
                if (f.Operator == FilterOperators.In)
                    return f.Values!.Select(v => (Expression)Expression.AndAlso(Expression.GreaterThanOrEqual(member, D(v)), Expression.LessThan(member, D(v, 1))))
                        .Aggregate(Expression.OrElse);
                var (from, to) = f.Operator == FilterOperators.Between && f.ValueTo is DateTime b && b < (DateTime)f.Value!
                    ? (f.ValueTo, f.Value) : (f.Value, f.ValueTo);
                return f.Operator switch
                {
                    FilterOperators.Eq => Expression.AndAlso(Expression.GreaterThanOrEqual(member, D(from)), Expression.LessThan(member, D(from, 1))),
                    FilterOperators.Neq => Expression.OrElse(Expression.LessThan(member, D(from)), Expression.GreaterThanOrEqual(member, D(from, 1))),
                    FilterOperators.Gt => Expression.GreaterThanOrEqual(member, D(from, 1)),
                    FilterOperators.Gte => Expression.GreaterThanOrEqual(member, D(from)),
                    FilterOperators.Lt => Expression.LessThan(member, D(from)),
                    FilterOperators.Lte => Expression.LessThan(member, D(from, 1)),
                    FilterOperators.Between => Expression.AndAlso(Expression.GreaterThanOrEqual(member, D(from)), Expression.LessThan(member, D(to, 1))),
                    _ => throw new ValidationException($"Operator '{f.Operator}' is not supported for '{f.Column.Key}'."),
                };
            }
        }
        throw new ValidationException($"Unsupported column '{f.Column.Key}'.");
    }

    private IQueryable<TRow> ApplySort(IQueryable<TRow> source, IReadOnlyList<ValidatedSort> sorts)
    {
        var effective = sorts.Count > 0
            ? sorts.ToList()
            : [new ValidatedSort(Metadata.Column(Metadata.DefaultSortColumn)!, Metadata.DefaultSortDescending)];

        IOrderedQueryable<TRow>? ordered = null;
        foreach (var s in effective)
        {
            var col = s.Column.DaysUntilColumn is { } dc ? Metadata.Column(dc)! : s.Column.DaysSinceColumn is { } ds ? Metadata.Column(ds)! : s.Column;
            var desc = s.Column.DaysSinceColumn is not null ? !s.Descending : s.Descending;
            ordered = OrderBy(ordered ?? (IQueryable<TRow>)source, _props[col.Key], desc, ordered is not null);
        }
        if (_idProp is not null) ordered = OrderBy(ordered!, _idProp, false, true); // stable paging
        return ordered!;
    }

    private static IOrderedQueryable<TRow> OrderBy(IQueryable<TRow> source, PropertyInfo prop, bool desc, bool then)
    {
        var p = Expression.Parameter(typeof(TRow), "r");
        var lambda = Expression.Lambda(Expression.Property(p, prop), p);
        var method = (then, desc) switch
        {
            (false, false) => nameof(Queryable.OrderBy),
            (false, true) => nameof(Queryable.OrderByDescending),
            (true, false) => nameof(Queryable.ThenBy),
            _ => nameof(Queryable.ThenByDescending),
        };
        var call = Expression.Call(typeof(Queryable), method, [typeof(TRow), prop.PropertyType], source.Expression, Expression.Quote(lambda));
        return (IOrderedQueryable<TRow>)source.Provider.CreateQuery<TRow>(call);
    }

    private static readonly MethodInfo ToLowerMethod = typeof(string).GetMethod(nameof(string.ToLower), Type.EmptyTypes)!;

    private static Expression Lower(Expression member) => Expression.Call(member, ToLowerMethod);

    /// <summary>null-safe, case-insensitive string call: r.X != null &amp;&amp; r.X.ToLower().Method(value)</summary>
    private static Expression StringCall(Expression member, string method, string value)
    {
        var mi = typeof(string).GetMethod(method, [typeof(string)])!;
        return Expression.AndAlso(
            Expression.NotEqual(member, Expression.Constant(null, typeof(string))),
            Expression.Call(Lower(member), mi, Param(value)));
    }

    private static Expression InList(Expression member, List<string> values)
    {
        var contains = typeof(Enumerable).GetMethods().First(m => m.Name == nameof(Enumerable.Contains) && m.GetParameters().Length == 2)
            .MakeGenericMethod(typeof(string));
        return Expression.Call(contains, ParamOf(values, typeof(List<string>)), member);
    }

    /// <summary>Wraps a value in a closure-like holder so EF Core emits a SQL parameter instead of a literal.</summary>
    private static Expression Param(string value) => ParamOf(value, typeof(string));

    private static Expression ParamOf(object value, Type targetType)
    {
        var holderType = typeof(ValueHolder<>).MakeGenericType(value.GetType());
        var holder = Activator.CreateInstance(holderType, value)!;
        Expression access = Expression.Property(Expression.Constant(holder), "Value");
        return access.Type == targetType ? access : Expression.Convert(access, targetType);
    }
}

/// <summary>Holder used to make EF Core parameterise filter values.</summary>
internal sealed class ValueHolder<T>(T value)
{
    public T Value { get; } = value;
}

/// <summary>Re-targets a predicate's parameter so it can be combined with other filter expressions.</summary>
internal sealed class ParameterReplacer : ExpressionVisitor
{
    private readonly ParameterExpression _from;
    private readonly ParameterExpression _to;
    public Expression Body { get; }

    public ParameterReplacer(LambdaExpression lambda, ParameterExpression to)
    {
        _from = lambda.Parameters[0];
        _to = to;
        Body = Visit(lambda.Body);
    }

    protected override Expression VisitParameter(ParameterExpression node) => node == _from ? _to : base.VisitParameter(node);
}
