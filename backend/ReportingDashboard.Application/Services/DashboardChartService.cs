using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using ReportingDashboard.Application.Common;
using ReportingDashboard.Domain.Entities;

namespace ReportingDashboard.Application.Services;

/// <summary>A chart built in Chart settings from a chart type, a data source and measures.</summary>
public class DashboardCustomChartDto
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Visual { get; set; } = "";
    public string Source { get; set; } = "";
    public List<string> MetricIds { get; set; } = [];
}

/// <summary>Which charts the dashboard shows, for every user. Chosen by an administrator.</summary>
public class DashboardChartsDto
{
    public List<string> Enabled { get; set; } = [];
    public List<DashboardCustomChartDto> Custom { get; set; } = [];
    /// <summary>False until an administrator saves a selection (the app then shows its default charts).</summary>
    public bool Saved { get; set; }
    public DateTime? UpdatedAt { get; set; }
    public string? UpdatedBy { get; set; }
}

public interface IDashboardChartService
{
    Task<DashboardChartsDto> GetAsync(CancellationToken ct);
    Task<DashboardChartsDto> SaveAsync(DashboardChartsDto request, CancellationToken ct);
}

/// <summary>
/// The dashboard chart selection, shared by all users and changed only by administrators (enforced by the API).
/// Stored in the existing preference table under a reserved owner name that no account can have
/// (user names allow only letters, digits, dot, dash and underscore), so no schema change is needed.
/// </summary>
public partial class DashboardChartService(IAppDbContext db, ICurrentUser user, IClock clock) : IDashboardChartService
{
    public const string Owner = "*";
    public const string StorageKey = "__dashboard-charts";
    public const int MaxEnabled = 100, MaxCustom = 30;
    public static readonly string[] Sources = ["trend", "business-unit", "usage", "vendor-risk"];

    [GeneratedRegex("^[a-z0-9-]{1,80}$")] private static partial Regex ChartId();
    [GeneratedRegex("^custom-[a-z0-9-]{1,60}$")] private static partial Regex CustomId();
    [GeneratedRegex("^[a-z0-9-]{1,40}$")] private static partial Regex Visual();
    [GeneratedRegex("^[A-Za-z0-9-]{1,40}$")] private static partial Regex Metric();

    public async Task<DashboardChartsDto> GetAsync(CancellationToken ct)
    {
        var row = await db.ColumnPreferences.AsNoTracking().FirstOrDefaultAsync(p => p.UserName == Owner && p.ReportId == StorageKey, ct);
        if (row is null) return new DashboardChartsDto();
        try
        {
            var stored = JsonSerializer.Deserialize<DashboardChartsDto>(row.LayoutJson, HistoryService.Json) ?? new();
            var valid = Validate(stored);
            valid.Saved = true;
            valid.UpdatedAt = DateTime.SpecifyKind(row.UpdatedAt, DateTimeKind.Utc);
            valid.UpdatedBy = stored.UpdatedBy;
            return valid;
        }
        catch (Exception ex) when (ex is JsonException or ValidationException)
        {
            return new DashboardChartsDto(); // unreadable record: the app falls back to its default charts
        }
    }

    public async Task<DashboardChartsDto> SaveAsync(DashboardChartsDto request, CancellationToken ct)
    {
        var valid = Validate(request ?? throw new ValidationException("A chart selection is required."));
        valid.UpdatedBy = user.UserName;
        var row = await db.ColumnPreferences.FirstOrDefaultAsync(p => p.UserName == Owner && p.ReportId == StorageKey, ct);
        if (row is null)
        {
            row = new UserColumnPreference { UserName = Owner, ReportId = StorageKey };
            db.ColumnPreferences.Add(row);
        }
        row.LayoutJson = JsonSerializer.Serialize(valid, HistoryService.Json);
        row.UpdatedAt = clock.UtcNow;
        await db.SaveChangesAsync(ct);
        valid.Saved = true;
        valid.UpdatedAt = DateTime.SpecifyKind(row.UpdatedAt, DateTimeKind.Utc);
        return valid;
    }

    /// <summary>Returns a clean copy with only well-formed values; throws on anything invalid.</summary>
    public static DashboardChartsDto Validate(DashboardChartsDto input)
    {
        var errors = new List<string>();
        var enabled = (input.Enabled ?? []).Select(e => (e ?? "").Trim()).Distinct().ToList();
        if (enabled.Count > MaxEnabled) errors.Add($"At most {MaxEnabled} charts can be on the dashboard.");
        if (enabled.Any(e => !ChartId().IsMatch(e))) errors.Add("A chart id is not valid.");

        var custom = new List<DashboardCustomChartDto>();
        if ((input.Custom?.Count ?? 0) > MaxCustom) errors.Add($"At most {MaxCustom} custom charts.");
        foreach (var c in (input.Custom ?? []).Take(MaxCustom))
        {
            var name = (c.Name ?? "").Trim();
            var label = string.IsNullOrEmpty(name) ? "A custom chart" : $"Chart '{name}'";
            if (!CustomId().IsMatch(c.Id ?? "")) errors.Add($"{label} has an invalid id.");
            if (name.Length is 0 or > 60) errors.Add($"{label}: the name must be 1–60 characters.");
            if (!Visual().IsMatch(c.Visual ?? "")) errors.Add($"{label}: unknown chart type.");
            if (!Sources.Contains(c.Source)) errors.Add($"{label}: unknown data source.");
            var metrics = c.MetricIds ?? [];
            if (metrics.Count is 0 or > 6 || metrics.Any(m => !Metric().IsMatch(m ?? ""))) errors.Add($"{label}: choose 1–6 valid measures.");
            custom.Add(new DashboardCustomChartDto { Id = c.Id ?? "", Name = name, Visual = c.Visual ?? "", Source = c.Source ?? "", MetricIds = metrics.Take(6).ToList() });
        }
        if (custom.Select(c => c.Id).Distinct().Count() != custom.Count) errors.Add("Custom chart ids must be unique.");
        if (errors.Count > 0) throw new ValidationException("The chart selection is not valid.", errors);
        return new DashboardChartsDto { Enabled = enabled, Custom = custom };
    }
}
