using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using ReportingDashboard.Application.Auth;
using ReportingDashboard.Application.Common;
using ReportingDashboard.Domain.Entities;
using ReportingDashboard.Infrastructure.Persistence;

namespace ReportingDashboard.Infrastructure.Auth;

/// <summary>
/// Credential validation with salted PBKDF2 hashes (ASP.NET Core Identity <see cref="IPasswordHasher{TUser}"/>),
/// account lockout after repeated failures, and inactive-account handling. Plaintext passwords are never stored or logged.
/// </summary>
public sealed class AuthService(AppDbContext db, IPasswordHasher<AppUser> hasher, IClock clock, IOptions<AuthOptions> options, ILogger<AuthService> logger) : IAuthService
{
    // Verified against when the user does not exist, so response time does not reveal valid user names.
    private static readonly Lazy<string> DummyHash = new(() => new PasswordHasher<AppUser>().HashPassword(new AppUser(), Guid.NewGuid().ToString("N")));

    public async Task<LoginResult> ValidateCredentialsAsync(LoginRequest request, CancellationToken ct)
    {
        var o = options.Value;
        var login = (request.UserNameOrEmail ?? "").Trim().ToLowerInvariant();
        var password = request.Password ?? "";
        if (login.Length == 0 || login.Length > 150 || password.Length == 0 || password.Length > 256)
            return LoginResult.Fail(LoginFailure.InvalidCredentials);

        var user = await db.Users.FirstOrDefaultAsync(u => u.UserName.ToLower() == login || u.Email.ToLower() == login, ct);
        if (user is null || user.PasswordHash is null)
        {
            hasher.VerifyHashedPassword(new AppUser(), DummyHash.Value, password);
            logger.LogInformation("Failed sign-in for unknown or password-less account");
            return LoginResult.Fail(LoginFailure.InvalidCredentials);
        }

        var now = clock.UtcNow;
        if (user.LockoutEndUtc is { } end && end > now)
        {
            logger.LogWarning("Sign-in attempt for locked account {UserId}", user.Id);
            return LoginResult.Fail(LoginFailure.LockedOut, end);
        }

        var verification = hasher.VerifyHashedPassword(user, user.PasswordHash, password);
        if (verification == PasswordVerificationResult.Failed)
        {
            user.FailedLoginCount++;
            if (user.FailedLoginCount >= o.MaxFailedAttempts)
            {
                user.LockoutEndUtc = now.AddMinutes(o.LockoutMinutes);
                user.FailedLoginCount = 0;
                await db.SaveChangesAsync(ct);
                logger.LogWarning("Account {UserId} locked for {Minutes} minutes after repeated failures", user.Id, o.LockoutMinutes);
                return LoginResult.Fail(LoginFailure.LockedOut, user.LockoutEndUtc);
            }
            await db.SaveChangesAsync(ct);
            logger.LogInformation("Failed sign-in for account {UserId} ({Count} consecutive)", user.Id, user.FailedLoginCount);
            return LoginResult.Fail(LoginFailure.InvalidCredentials);
        }

        if (!user.IsActive)
        {
            logger.LogInformation("Sign-in refused for inactive account {UserId}", user.Id);
            return LoginResult.Fail(LoginFailure.Inactive);
        }

        if (verification == PasswordVerificationResult.SuccessRehashNeeded) user.PasswordHash = hasher.HashPassword(user, password);
        user.FailedLoginCount = 0;
        user.LockoutEndUtc = null;
        var previousLogin = user.LastLoginUtc;
        user.LastLoginUtc = now;
        await db.SaveChangesAsync(ct);
        logger.LogInformation("Account {UserId} signed in", user.Id);
        return LoginResult.Success(ToDto(user) with { LastLoginUtc = previousLogin });
    }

    public async Task<AuthUserDto?> GetActiveUserAsync(int userId, CancellationToken ct)
    {
        var user = await db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == userId, ct);
        return user is { IsActive: true, PasswordHash: not null } ? ToDto(user) : null;
    }

    public async Task SetPasswordAsync(string userName, string password, CancellationToken ct)
    {
        if (password.Length < 8) throw new ValidationException("Passwords must be at least 8 characters.");
        var user = await db.Users.FirstOrDefaultAsync(u => u.UserName == userName, ct) ?? throw new NotFoundException($"User '{userName}' was not found.");
        user.PasswordHash = hasher.HashPassword(user, password);
        user.FailedLoginCount = 0;
        user.LockoutEndUtc = null;
        await db.SaveChangesAsync(ct);
    }

    private static AuthUserDto ToDto(AppUser u) => new(u.Id, u.UserName, u.DisplayName, u.Email, u.Role,
        u.LastLoginUtc is { } l ? DateTime.SpecifyKind(l, DateTimeKind.Utc) : null);
}

/// <summary>Gives the seeded demo accounts a password from configuration (never hard-coded in source).</summary>
public sealed class DemoCredentialsBootstrapper(AppDbContext db, IPasswordHasher<AppUser> hasher, IOptions<AuthOptions> options, ILogger<DemoCredentialsBootstrapper> logger)
{
    public static readonly string[] DemoUserNames = [DemoDataSeeder.DemoUser, "demo.manager", "demo.admin"];

    public async Task EnsureAsync(CancellationToken ct = default)
    {
        var password = options.Value.DemoUserPassword;
        if (string.IsNullOrWhiteSpace(password))
        {
            logger.LogWarning("Auth:DemoUserPassword is not configured; demo accounts cannot sign in. Set it with user-secrets or an environment variable.");
            return;
        }
        // The configured value is the source of truth for the demo accounts: (re)hash whenever it is missing or has changed.
        var users = (await db.Users.Where(u => DemoUserNames.Contains(u.UserName)).ToListAsync(ct))
            .Where(u => u.PasswordHash is null || hasher.VerifyHashedPassword(u, u.PasswordHash, password) == PasswordVerificationResult.Failed)
            .ToList();
        foreach (var u in users)
        {
            u.PasswordHash = hasher.HashPassword(u, password);
            u.FailedLoginCount = 0;
            u.LockoutEndUtc = null;
        }
        if (users.Count > 0)
        {
            await db.SaveChangesAsync(ct);
            logger.LogInformation("Configured passwords for {Count} demo accounts", users.Count);
        }
    }
}
