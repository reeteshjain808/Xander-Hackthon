using System.Diagnostics;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using ReportingDashboard.Application.Common;
using ReportingDashboard.Application.Reports;
using ReportingDashboard.Domain.Entities;

namespace ReportingDashboard.Application.Services;

public class ReportSearchResult
{
    public required string ReportId { get; init; }
    public required string ReportName { get; init; }
    public required IReadOnlyList<Dictionary<string, object?>> Rows { get; init; }
    public int Total { get; init; }
    public int Page { get; init; }
    public int PageSize { get; init; }
    public int TotalPages => PageSize <= 0 ? 0 : (int)Math.Ceiling(Total / (double)PageSize);
    public required ReportQuery AppliedQuery { get; init; }
    public int DurationMs { get; init; }
}

public record LookupValuesDto(string Key, IReadOnlyList<string> Values);
public record ReportFiltersDto(string ReportId, IReadOnlyList<FilterOptionDto> Fields, IReadOnlyList<string> DateTokens);

public interface IReportService
{
    Task<IReadOnlyList<ReportSummaryDto>> GetReportsAsync(CancellationToken ct);
    ReportMetadata GetMetadata(string reportId);
    Task<ReportFiltersDto> GetFiltersAsync(string reportId, CancellationToken ct);
    Task<ReportSearchResult> SearchAsync(string reportId, ReportQuery query, string source, string? naturalLanguage, CancellationToken ct);
    Task<ReportPageData> GetAllRowsAsync(string reportId, ReportQuery query, CancellationToken ct);
}

public class ReportService(IAppDbContext db, IReportCatalog catalog, IClock clock, IHistoryService history, ILogger<ReportService> logger) : IReportService
{
    public async Task<IReadOnlyList<ReportSummaryDto>> GetReportsAsync(CancellationToken ct)
    {
        var stats = await db.ReportRuns.GroupBy(r => r.ReportId)
            .Select(g => new { ReportId = g.Key, Count = g.Count(), Last = g.Max(r => r.RunAt) })
            .ToListAsync(ct);
        var list = new List<ReportSummaryDto>();
        foreach (var r in catalog.All)
        {
            var m = r.Metadata;
            var total = await r.CountAsync(db, new ValidatedQuery(), clock.Today, ct);
            var s = stats.FirstOrDefault(x => x.ReportId == m.Id);
            list.Add(new ReportSummaryDto(m.Id, m.Name, m.Category, m.Description, m.Icon, m.Columns.Count,
                m.Columns.Count(c => c.DefaultVisible), total, s?.Last, s?.Count ?? 0));
        }
        return list;
    }

    public ReportMetadata GetMetadata(string reportId) => catalog.Get(reportId).Metadata;

    public async Task<ReportFiltersDto> GetFiltersAsync(string reportId, CancellationToken ct)
    {
        var report = catalog.Get(reportId);
        var fields = new List<FilterOptionDto>();
        foreach (var col in report.Metadata.Columns.Where(c => c.Filterable))
        {
            IReadOnlyList<string>? options = col.Options;
            if (col.Lookup)
            {
                var groups = await report.GroupAsync(db, new ValidatedQuery(), clock.Today, col.Key, null, 50, ct);
                options = groups.Select(g => g.Key).OrderBy(k => k).ToList();
            }
            fields.Add(new FilterOptionDto(col.Key, col.Header, col.Type, col.Operators, options));
        }
        return new ReportFiltersDto(report.Metadata.Id, fields, DateTokens.Supported);
    }

    public async Task<ReportSearchResult> SearchAsync(string reportId, ReportQuery query, string source, string? naturalLanguage, CancellationToken ct)
    {
        var report = catalog.Get(reportId);
        var validated = QueryValidator.ValidateOrThrow(report.Metadata, query, clock.Today);
        var sw = Stopwatch.StartNew();
        var data = await report.QueryAsync(db, validated, clock.Today, paged: true, ct);
        sw.Stop();
        logger.LogInformation("Report {ReportId} searched by {Source}: {Total} rows in {Ms} ms", reportId, source, data.Total, sw.ElapsedMilliseconds);

        if (validated.Page == 1)
            await history.RecordAsync(report.Metadata.Id, source, query, data.Total, (int)sw.ElapsedMilliseconds, null, naturalLanguage, ct);

        return new ReportSearchResult
        {
            ReportId = report.Metadata.Id,
            ReportName = report.Metadata.Name,
            Rows = data.Rows,
            Total = data.Total,
            Page = validated.Page,
            PageSize = validated.PageSize,
            AppliedQuery = query,
            DurationMs = (int)sw.ElapsedMilliseconds,
        };
    }

    /// <summary>All rows matching the query (filters + search + sort), capped at <see cref="QueryLimits.MaxExportRows"/>. Used by exports.</summary>
    public async Task<ReportPageData> GetAllRowsAsync(string reportId, ReportQuery query, CancellationToken ct)
    {
        var report = catalog.Get(reportId);
        var copy = new ReportQuery { Search = query.Search, Filters = query.Filters, Sort = query.Sort, Page = 1, PageSize = QueryLimits.MaxExportRows };
        var validated = QueryValidator.ValidateOrThrow(report.Metadata, copy, clock.Today, allowLargePage: true);
        return await report.QueryAsync(db, validated, clock.Today, paged: false, ct);
    }
}

// ------------------------------------------------------------------ history

public record ReportRunDto(long Id, string ReportId, string ReportName, string Source, string? ExportFormat, string? NaturalLanguageQuery,
    ReportQuery? Query, int RecordCount, int DurationMs, DateTime RunAt, string UserName);

public interface IHistoryService
{
    Task RecordAsync(string reportId, string source, ReportQuery query, int recordCount, int durationMs, string? exportFormat, string? naturalLanguage, CancellationToken ct);
    Task<PagedList<ReportRunDto>> GetHistoryAsync(string? reportId, string? source, int page, int pageSize, CancellationToken ct);
    Task<int> ClearAsync(CancellationToken ct);
}

public record PagedList<T>(IReadOnlyList<T> Items, int Total, int Page, int PageSize);

public class HistoryService(IAppDbContext db, ICurrentUser user, IClock clock, IReportCatalog catalog) : IHistoryService
{
    internal static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public async Task RecordAsync(string reportId, string source, ReportQuery query, int recordCount, int durationMs, string? exportFormat, string? naturalLanguage, CancellationToken ct)
    {
        var json = JsonSerializer.Serialize(new ReportQuery { Search = query.Search, Filters = query.Filters, Sort = query.Sort, PageSize = query.PageSize }, Json);
        var since = clock.UtcNow.AddSeconds(-30);
        // De-duplicate identical grid refreshes in a short window.
        var duplicate = source == RunSources.Grid && await db.ReportRuns.AnyAsync(r =>
            r.UserName == user.UserName && r.ReportId == reportId && r.Source == source && r.QueryJson == json && r.RunAt >= since, ct);
        if (duplicate) return;

        db.ReportRuns.Add(new ReportRun
        {
            UserName = user.UserName,
            ReportId = reportId,
            Source = source,
            ExportFormat = exportFormat,
            NaturalLanguageQuery = naturalLanguage?.Length > 500 ? naturalLanguage[..500] : naturalLanguage,
            QueryJson = json,
            RecordCount = recordCount,
            DurationMs = durationMs,
            RunAt = clock.UtcNow,
        });
        await db.SaveChangesAsync(ct);
    }

    public async Task<PagedList<ReportRunDto>> GetHistoryAsync(string? reportId, string? source, int page, int pageSize, CancellationToken ct)
    {
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 200);
        var q = db.ReportRuns.AsNoTracking().AsQueryable();
        if (!string.IsNullOrWhiteSpace(reportId)) q = q.Where(r => r.ReportId == reportId);
        if (!string.IsNullOrWhiteSpace(source)) q = q.Where(r => r.Source == source);
        var total = await q.CountAsync(ct);
        var rows = await q.OrderByDescending(r => r.RunAt).ThenByDescending(r => r.Id).Skip((page - 1) * pageSize).Take(pageSize).ToListAsync(ct);
        return new PagedList<ReportRunDto>(rows.Select(ToDto).ToList(), total, page, pageSize);
    }

    public async Task<int> ClearAsync(CancellationToken ct)
    {
        var mine = await db.ReportRuns.Where(r => r.UserName == user.UserName).ToListAsync(ct);
        db.ReportRuns.RemoveRange(mine);
        await db.SaveChangesAsync(ct);
        return mine.Count;
    }

    internal ReportRunDto ToDto(ReportRun r) => new(r.Id, r.ReportId, catalog.Find(r.ReportId)?.Metadata.Name ?? r.ReportId, r.Source, r.ExportFormat,
        r.NaturalLanguageQuery, TryParse(r.QueryJson), r.RecordCount, r.DurationMs, DateTime.SpecifyKind(r.RunAt, DateTimeKind.Utc), r.UserName);

    internal static ReportQuery? TryParse(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return null;
        try { return JsonSerializer.Deserialize<ReportQuery>(json, Json); } catch (JsonException) { return null; }
    }
}

// ------------------------------------------------------------------ column preferences

public class ColumnLayoutItem
{
    public string Key { get; set; } = "";
    public bool Visible { get; set; }
    public int Width { get; set; }
    public int Order { get; set; }
}

public class ColumnPreferencesDto
{
    public string ReportId { get; set; } = "";
    public List<ColumnLayoutItem> Columns { get; set; } = [];
    public bool IsDefault { get; set; }
    public DateTime? UpdatedAt { get; set; }
}

public class SaveColumnPreferencesRequest
{
    public string ReportId { get; set; } = "";
    public List<ColumnLayoutItem> Columns { get; set; } = [];
}

public interface IColumnPreferenceService
{
    Task<ColumnPreferencesDto> GetAsync(string reportId, CancellationToken ct);
    Task<ColumnPreferencesDto> SaveAsync(SaveColumnPreferencesRequest request, CancellationToken ct);
    Task<ColumnPreferencesDto> ResetAsync(string reportId, CancellationToken ct);
    ColumnPreferencesDto Default(string reportId);
}

public class ColumnPreferenceService(IAppDbContext db, ICurrentUser user, IReportCatalog catalog, IClock clock) : IColumnPreferenceService
{
    public const int MinWidth = 60, MaxWidth = 800;

    public ColumnPreferencesDto Default(string reportId)
    {
        var meta = catalog.Get(reportId).Metadata;
        return new ColumnPreferencesDto
        {
            ReportId = meta.Id,
            IsDefault = true,
            Columns = meta.Columns.Select((c, i) => new ColumnLayoutItem { Key = c.Key, Visible = c.DefaultVisible, Width = c.DefaultWidth, Order = i }).ToList(),
        };
    }

    public async Task<ColumnPreferencesDto> GetAsync(string reportId, CancellationToken ct)
    {
        var meta = catalog.Get(reportId).Metadata;
        var pref = await db.ColumnPreferences.AsNoTracking().FirstOrDefaultAsync(p => p.UserName == user.UserName && p.ReportId == meta.Id, ct);
        if (pref is null) return Default(meta.Id);
        var saved = JsonSerializer.Deserialize<List<ColumnLayoutItem>>(pref.LayoutJson, HistoryService.Json) ?? [];
        return new ColumnPreferencesDto { ReportId = meta.Id, Columns = Normalize(meta, saved), IsDefault = false, UpdatedAt = DateTime.SpecifyKind(pref.UpdatedAt, DateTimeKind.Utc) };
    }

    public async Task<ColumnPreferencesDto> SaveAsync(SaveColumnPreferencesRequest request, CancellationToken ct)
    {
        var meta = catalog.Get(request.ReportId).Metadata;
        var unknown = request.Columns.Where(c => meta.Column(c.Key) is null).Select(c => c.Key).ToList();
        if (unknown.Count > 0) throw new ValidationException("Unknown columns in layout.", unknown.Select(u => $"Unknown column '{u}'."));
        var normalized = Normalize(meta, request.Columns);
        if (!normalized.Any(c => c.Visible)) throw new ValidationException("At least one column must be visible.");

        var pref = await db.ColumnPreferences.FirstOrDefaultAsync(p => p.UserName == user.UserName && p.ReportId == meta.Id, ct);
        if (pref is null)
        {
            pref = new UserColumnPreference { UserName = user.UserName, ReportId = meta.Id };
            db.ColumnPreferences.Add(pref);
        }
        pref.LayoutJson = JsonSerializer.Serialize(normalized, HistoryService.Json);
        pref.UpdatedAt = clock.UtcNow;
        await db.SaveChangesAsync(ct);
        return new ColumnPreferencesDto { ReportId = meta.Id, Columns = normalized, IsDefault = false, UpdatedAt = DateTime.SpecifyKind(pref.UpdatedAt, DateTimeKind.Utc) };
    }

    public async Task<ColumnPreferencesDto> ResetAsync(string reportId, CancellationToken ct)
    {
        var meta = catalog.Get(reportId).Metadata;
        var pref = await db.ColumnPreferences.FirstOrDefaultAsync(p => p.UserName == user.UserName && p.ReportId == meta.Id, ct);
        if (pref is not null)
        {
            db.ColumnPreferences.Remove(pref);
            await db.SaveChangesAsync(ct);
        }
        return Default(meta.Id);
    }

    /// <summary>Ensures every metadata column appears exactly once, widths are clamped, and order is contiguous.</summary>
    public static List<ColumnLayoutItem> Normalize(ReportMetadata meta, IEnumerable<ColumnLayoutItem> items)
    {
        var result = new List<ColumnLayoutItem>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var item in items.OrderBy(i => i.Order))
        {
            var col = meta.Column(item.Key);
            if (col is null || !seen.Add(col.Key)) continue;
            result.Add(new ColumnLayoutItem { Key = col.Key, Visible = item.Visible, Width = Math.Clamp(item.Width <= 0 ? col.DefaultWidth : item.Width, MinWidth, MaxWidth) });
        }
        foreach (var col in meta.Columns.Where(c => !seen.Contains(c.Key)))
            result.Add(new ColumnLayoutItem { Key = col.Key, Visible = false, Width = col.DefaultWidth });
        for (var i = 0; i < result.Count; i++) result[i].Order = i;
        return result;
    }
}

// ------------------------------------------------------------------ saved reports

public class SavedReportDto
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string Description { get; set; } = "";
    public string ReportId { get; set; } = "";
    public string ReportName { get; set; } = "";
    public ReportQuery Query { get; set; } = new();
    public List<ColumnLayoutItem>? Columns { get; set; }
    public bool IsFavorite { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? LastRunAt { get; set; }
}

public class SaveReportRequest
{
    public string Name { get; set; } = "";
    public string? Description { get; set; }
    public string ReportId { get; set; } = "";
    public ReportQuery Query { get; set; } = new();
    public List<ColumnLayoutItem>? Columns { get; set; }
    public bool IsFavorite { get; set; }
}

public interface ISavedReportService
{
    Task<IReadOnlyList<SavedReportDto>> ListAsync(CancellationToken ct);
    Task<SavedReportDto> GetAsync(int id, CancellationToken ct);
    Task<SavedReportDto> CreateAsync(SaveReportRequest request, CancellationToken ct);
    Task<SavedReportDto> UpdateAsync(int id, SaveReportRequest request, CancellationToken ct);
    Task DeleteAsync(int id, CancellationToken ct);
    Task<SavedReportDto> MarkRunAsync(int id, CancellationToken ct);
}

public class SavedReportService(IAppDbContext db, ICurrentUser user, IReportCatalog catalog, IClock clock) : ISavedReportService
{
    public async Task<IReadOnlyList<SavedReportDto>> ListAsync(CancellationToken ct)
    {
        var rows = await db.SavedReports.AsNoTracking().Where(s => s.UserName == user.UserName)
            .OrderByDescending(s => s.IsFavorite).ThenByDescending(s => s.LastRunAt ?? s.CreatedAt).ToListAsync(ct);
        return rows.Select(ToDto).ToList();
    }

    public async Task<SavedReportDto> GetAsync(int id, CancellationToken ct) => ToDto(await Find(id, ct));

    public async Task<SavedReportDto> CreateAsync(SaveReportRequest request, CancellationToken ct)
    {
        var entity = new SavedReport { UserName = user.UserName, CreatedAt = clock.UtcNow };
        Apply(entity, request);
        db.SavedReports.Add(entity);
        await db.SaveChangesAsync(ct);
        return ToDto(entity);
    }

    public async Task<SavedReportDto> UpdateAsync(int id, SaveReportRequest request, CancellationToken ct)
    {
        var entity = await Find(id, ct);
        Apply(entity, request);
        await db.SaveChangesAsync(ct);
        return ToDto(entity);
    }

    public async Task DeleteAsync(int id, CancellationToken ct)
    {
        var entity = await Find(id, ct);
        db.SavedReports.Remove(entity);
        await db.SaveChangesAsync(ct);
    }

    public async Task<SavedReportDto> MarkRunAsync(int id, CancellationToken ct)
    {
        var entity = await Find(id, ct);
        entity.LastRunAt = clock.UtcNow;
        await db.SaveChangesAsync(ct);
        return ToDto(entity);
    }

    private void Apply(SavedReport entity, SaveReportRequest request)
    {
        var errors = new List<string>();
        if (string.IsNullOrWhiteSpace(request.Name)) errors.Add("Name is required.");
        if (request.Name?.Length > 120) errors.Add("Name must be 120 characters or fewer.");
        if (request.Description?.Length > 500) errors.Add("Description must be 500 characters or fewer.");
        var meta = catalog.Find(request.ReportId)?.Metadata;
        if (meta is null) errors.Add($"Unknown report '{request.ReportId}'.");
        else
        {
            var (_, qErrors) = QueryValidator.Validate(meta, request.Query, clock.Today);
            errors.AddRange(qErrors);
        }
        if (errors.Count > 0) throw new ValidationException("The saved report is invalid.", errors);

        entity.Name = request.Name!.Trim();
        entity.Description = request.Description?.Trim() ?? "";
        entity.ReportId = meta!.Id;
        entity.QueryJson = JsonSerializer.Serialize(request.Query, HistoryService.Json);
        entity.LayoutJson = request.Columns is null ? null : JsonSerializer.Serialize(ColumnPreferenceService.Normalize(meta, request.Columns), HistoryService.Json);
        entity.IsFavorite = request.IsFavorite;
    }

    private async Task<SavedReport> Find(int id, CancellationToken ct) =>
        await db.SavedReports.FirstOrDefaultAsync(s => s.Id == id && s.UserName == user.UserName, ct)
        ?? throw new NotFoundException($"Saved report {id} was not found.");

    private SavedReportDto ToDto(SavedReport s) => new()
    {
        Id = s.Id,
        Name = s.Name,
        Description = s.Description,
        ReportId = s.ReportId,
        ReportName = catalog.Find(s.ReportId)?.Metadata.Name ?? s.ReportId,
        Query = HistoryService.TryParse(s.QueryJson) ?? new ReportQuery(),
        Columns = s.LayoutJson is null ? null : JsonSerializer.Deserialize<List<ColumnLayoutItem>>(s.LayoutJson, HistoryService.Json),
        IsFavorite = s.IsFavorite,
        CreatedAt = DateTime.SpecifyKind(s.CreatedAt, DateTimeKind.Utc),
        LastRunAt = s.LastRunAt is { } l ? DateTime.SpecifyKind(l, DateTimeKind.Utc) : null,
    };
}
