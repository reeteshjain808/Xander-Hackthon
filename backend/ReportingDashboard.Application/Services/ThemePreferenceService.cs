using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using ReportingDashboard.Application.Common;
using ReportingDashboard.Domain.Entities;

namespace ReportingDashboard.Application.Services;

/// <summary>The theme in use: a light/dark/system mode plus a preset theme, or one of the user's custom themes.</summary>
public class ThemeSelectionDto
{
    public string Mode { get; set; } = "system";
    /// <summary>A preset theme id, or "custom" (then <see cref="CustomId"/> names the custom theme).</summary>
    public string Palette { get; set; } = "aurora";
    public string? CustomId { get; set; }
}

/// <summary>A user-designed theme. Colours are #rrggbb only; they become CSS variables in the browser.</summary>
public class CustomThemeDto
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    /// <summary>Preset the theme started from (supplies anything the user did not set).</summary>
    public string Base { get; set; } = "aurora";
    /// <summary>light, dark or system.</summary>
    public string Appearance { get; set; } = "system";
    /// <summary>Keys from <see cref="ThemePreferenceService.ColorKeys"/>; missing keys fall back to the base theme.</summary>
    public Dictionary<string, string> Colors { get; set; } = [];
    public List<string> Chart { get; set; } = [];
    /// <summary>Sign-in background animation: aurora, network, calm or none.</summary>
    public string Animation { get; set; } = "aurora";
    /// <summary>Corner radius of cards in px.</summary>
    public int Radius { get; set; } = 14;
    public DateTime? UpdatedAt { get; set; }
}

public class ThemePreferencesDto
{
    public ThemeSelectionDto Active { get; set; } = new();
    public List<CustomThemeDto> Custom { get; set; } = [];
    /// <summary>False when the user has never saved theme settings (the app then uses the default theme).</summary>
    public bool Saved { get; set; }
    public DateTime? UpdatedAt { get; set; }
}

public interface IThemePreferenceService
{
    Task<ThemePreferencesDto> GetAsync(CancellationToken ct);
    Task<ThemePreferencesDto> SaveAsync(ThemePreferencesDto request, CancellationToken ct);
}

/// <summary>
/// Per-user theme settings. Stored in the existing per-user preference table (<see cref="UserColumnPreference"/>) under a
/// reserved key, so no schema change is needed; every value is validated before it is stored.
/// </summary>
public partial class ThemePreferenceService(IAppDbContext db, ICurrentUser user, IClock clock) : IThemePreferenceService
{
    /// <summary>Reserved key in the per-user preference table (report ids never start with "__").</summary>
    public const string StorageKey = "__ui-theme";
    public const int MaxCustomThemes = 20;
    public static readonly string[] Presets = ["aurora", "midnight", "ocean", "neural", "modern", "emerald"];
    public static readonly string[] Modes = ["light", "dark", "system"];
    public static readonly string[] Animations = ["aurora", "network", "calm", "none"];
    public static readonly string[] ColorKeys =
        ["primary", "secondary", "accent", "background", "sidebar", "header", "card", "text", "button", "border", "gradientStart", "gradientEnd"];

    [GeneratedRegex("^#[0-9a-fA-F]{6}$")] private static partial Regex HexColor();
    [GeneratedRegex("^[a-z0-9-]{1,40}$")] private static partial Regex ThemeId();

    public async Task<ThemePreferencesDto> GetAsync(CancellationToken ct)
    {
        var row = await db.ColumnPreferences.AsNoTracking().FirstOrDefaultAsync(p => p.UserName == user.UserName && p.ReportId == StorageKey, ct);
        if (row is null) return new ThemePreferencesDto();
        try
        {
            var stored = JsonSerializer.Deserialize<ThemePreferencesDto>(row.LayoutJson, HistoryService.Json) ?? new();
            var valid = Validate(stored);
            valid.Saved = true;
            valid.UpdatedAt = DateTime.SpecifyKind(row.UpdatedAt, DateTimeKind.Utc);
            return valid;
        }
        catch (Exception ex) when (ex is JsonException or ValidationException)
        {
            return new ThemePreferencesDto(); // unreadable or outdated record: fall back to the default theme
        }
    }

    public async Task<ThemePreferencesDto> SaveAsync(ThemePreferencesDto request, CancellationToken ct)
    {
        var valid = Validate(request ?? throw new ValidationException("Theme settings are required."));
        var now = clock.UtcNow;
        foreach (var t in valid.Custom) t.UpdatedAt ??= now;

        var row = await db.ColumnPreferences.FirstOrDefaultAsync(p => p.UserName == user.UserName && p.ReportId == StorageKey, ct);
        if (row is null)
        {
            row = new UserColumnPreference { UserName = user.UserName, ReportId = StorageKey };
            db.ColumnPreferences.Add(row);
        }
        valid.Saved = true;
        valid.UpdatedAt = null;
        row.LayoutJson = JsonSerializer.Serialize(valid, HistoryService.Json);
        row.UpdatedAt = now;
        await db.SaveChangesAsync(ct);
        valid.UpdatedAt = DateTime.SpecifyKind(now, DateTimeKind.Utc);
        return valid;
    }

    /// <summary>Returns a clean copy containing only known, well-formed values; throws on anything invalid.</summary>
    public static ThemePreferencesDto Validate(ThemePreferencesDto input)
    {
        var errors = new List<string>();
        var custom = new List<CustomThemeDto>();
        if (input.Custom.Count > MaxCustomThemes) errors.Add($"You can save up to {MaxCustomThemes} custom themes.");

        foreach (var t in input.Custom.Take(MaxCustomThemes))
        {
            var name = (t.Name ?? "").Trim();
            var label = string.IsNullOrEmpty(name) ? "A custom theme" : $"Theme '{name}'";
            if (!ThemeId().IsMatch(t.Id ?? "")) errors.Add($"{label} has an invalid id.");
            if (name.Length is 0 or > 40) errors.Add($"{label}: the name must be 1–40 characters.");
            if (!Presets.Contains(t.Base)) errors.Add($"{label}: unknown base theme.");
            if (!Modes.Contains(t.Appearance)) errors.Add($"{label}: appearance must be light, dark or system.");
            if (!Animations.Contains(t.Animation)) errors.Add($"{label}: unknown background animation.");
            if (t.Radius is < 4 or > 24) errors.Add($"{label}: corner radius must be 4–24 px.");
            var colors = new Dictionary<string, string>();
            foreach (var (key, value) in t.Colors ?? [])
            {
                if (!ColorKeys.Contains(key)) errors.Add($"{label}: unknown colour '{key}'.");
                else if (!HexColor().IsMatch(value ?? "")) errors.Add($"{label}: {key} must be a colour like #1a2b3c.");
                else colors[key] = value!.ToLowerInvariant();
            }
            var chart = t.Chart ?? [];
            if (chart.Count > 10) errors.Add($"{label}: up to 10 chart colours.");
            if (chart.Any(c => !HexColor().IsMatch(c ?? ""))) errors.Add($"{label}: chart colours must look like #1a2b3c.");
            custom.Add(new CustomThemeDto
            {
                Id = t.Id ?? "", Name = name, Base = t.Base, Appearance = t.Appearance, Animation = t.Animation, Radius = t.Radius,
                Colors = colors, Chart = chart.Take(10).Select(c => (c ?? "").ToLowerInvariant()).ToList(), UpdatedAt = t.UpdatedAt,
            });
        }
        if (custom.Select(c => c.Id).Distinct().Count() != custom.Count) errors.Add("Custom theme ids must be unique.");

        var a = input.Active ?? new ThemeSelectionDto();
        if (!Modes.Contains(a.Mode)) errors.Add("Unknown theme mode.");
        var isCustom = a.Palette == "custom";
        if (!isCustom && !Presets.Contains(a.Palette)) errors.Add("Unknown theme.");
        if (isCustom && custom.All(c => c.Id != a.CustomId)) errors.Add("The selected custom theme does not exist.");

        if (errors.Count > 0) throw new ValidationException("Theme settings are not valid.", errors);
        return new ThemePreferencesDto
        {
            Active = new ThemeSelectionDto { Mode = a.Mode, Palette = a.Palette, CustomId = isCustom ? a.CustomId : null },
            Custom = custom,
        };
    }
}
