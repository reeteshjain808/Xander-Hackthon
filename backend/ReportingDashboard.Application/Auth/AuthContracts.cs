namespace ReportingDashboard.Application.Auth;

public class AuthOptions
{
    public const string SectionName = "Auth";
    /// <summary>Failed attempts before the account is temporarily locked.</summary>
    public int MaxFailedAttempts { get; set; } = 5;
    public int LockoutMinutes { get; set; } = 15;
    /// <summary>Idle timeout of a normal (non-remembered) session, sliding.</summary>
    public int SessionHours { get; set; } = 8;
    /// <summary>Lifetime of a "Remember me" session.</summary>
    public int RememberMeDays { get; set; } = 14;
    /// <summary>Shown on the login page for password resets and access requests.</summary>
    public string AdminContactEmail { get; set; } = "reporting-admin@example.com";
    /// <summary>
    /// Password assigned to the seeded demo accounts. Configure it per environment (user-secrets / environment variable);
    /// when empty, demo accounts get no password and cannot sign in.
    /// </summary>
    public string? DemoUserPassword { get; set; }
}

public class LoginRequest
{
    /// <summary>User name or email address.</summary>
    public string UserNameOrEmail { get; set; } = "";
    public string Password { get; set; } = "";
    public bool RememberMe { get; set; }
}

public record AuthUserDto(int Id, string UserName, string DisplayName, string Email, string Role, DateTime? LastLoginUtc);

public enum LoginFailure { None, InvalidCredentials, LockedOut, Inactive }

public sealed class LoginResult
{
    public bool Succeeded => Failure == LoginFailure.None;
    public LoginFailure Failure { get; init; }
    public AuthUserDto? User { get; init; }
    public DateTime? LockoutEndUtc { get; init; }

    public static LoginResult Success(AuthUserDto user) => new() { User = user };
    public static LoginResult Fail(LoginFailure failure, DateTime? lockoutEnd = null) => new() { Failure = failure, LockoutEndUtc = lockoutEnd };
}

public record AuthConfigDto(string AdminContactEmail, bool SsoEnabled, int SessionHours, int RememberMeDays, int MaxFailedAttempts, int LockoutMinutes);

public interface IAuthService
{
    /// <summary>Verifies credentials, applies lockout rules and records the result. Never reveals whether the user exists.</summary>
    Task<LoginResult> ValidateCredentialsAsync(LoginRequest request, CancellationToken ct);
    Task<AuthUserDto?> GetActiveUserAsync(int userId, CancellationToken ct);
    /// <summary>Hashes and stores a new password (used for seeding / administration).</summary>
    Task SetPasswordAsync(string userName, string password, CancellationToken ct);
}
