using Microsoft.EntityFrameworkCore;
using ReportingDashboard.Domain.Entities;

namespace ReportingDashboard.Application.Common;

/// <summary>Standard envelope for every JSON API response.</summary>
public class ApiResponse<T>
{
    public bool Success { get; init; }
    public T? Data { get; init; }
    public string? Message { get; init; }
    public IReadOnlyList<string> Errors { get; init; } = [];
    public string? TraceId { get; set; }

    public static ApiResponse<T> Ok(T data, string? message = null) => new() { Success = true, Data = data, Message = message };
    public static ApiResponse<T> Fail(string message, IEnumerable<string>? errors = null) =>
        new() { Success = false, Message = message, Errors = errors?.ToList() ?? [] };
}

/// <summary>Thrown for invalid client input; mapped to HTTP 400 by the API middleware.</summary>
public class ValidationException(string message, IEnumerable<string>? errors = null) : Exception(message)
{
    public IReadOnlyList<string> Errors { get; } = errors?.ToList() ?? [message];
}

/// <summary>Thrown when a resource does not exist; mapped to HTTP 404.</summary>
public class NotFoundException(string message) : Exception(message);

/// <summary>EF Core context abstraction so application services stay persistence-agnostic.</summary>
public interface IAppDbContext
{
    DbSet<BusinessUnit> BusinessUnits { get; }
    DbSet<Customer> Customers { get; }
    DbSet<Producer> Producers { get; }
    DbSet<Carrier> Carriers { get; }
    DbSet<Insured> Insureds { get; }
    DbSet<Policy> Policies { get; }
    DbSet<DeficiencyMaster> DeficiencyMasters { get; }
    DbSet<Deficiency> Deficiencies { get; }
    DbSet<DeficiencyWaiver> Waivers { get; }
    DbSet<InsuredStatusHistory> StatusHistory { get; }
    DbSet<NoticeParam> NoticeParams { get; }
    DbSet<AppUser> Users { get; }
    DbSet<UserColumnPreference> ColumnPreferences { get; }
    DbSet<SavedReport> SavedReports { get; }
    DbSet<ReportRun> ReportRuns { get; }
    Task<int> SaveChangesAsync(CancellationToken cancellationToken = default);
}

/// <summary>Resolves the calling user. Demo mode returns a fixed user; swap for a claims-based implementation when auth is added.</summary>
public interface ICurrentUser
{
    string UserName { get; }
    string DisplayName { get; }
}

/// <summary>Clock abstraction so date-relative logic (days remaining, "this month") is testable.</summary>
public interface IClock
{
    DateTime Today { get; }
    DateTime UtcNow { get; }
}

public sealed class SystemClock : IClock
{
    public DateTime Today => DateTime.Today;
    public DateTime UtcNow => DateTime.UtcNow;
}

/// <summary>Re-creates demo data on demand.</summary>
public interface IDemoDataSeeder
{
    Task SeedAsync(bool reset, CancellationToken ct = default);
}
