using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Options;
using ReportingDashboard.Application.Auth;
using ReportingDashboard.Application.Common;

namespace ReportingDashboard.API.Controllers;

/// <summary>
/// Sign-in / sign-out / session. The session is an encrypted, HttpOnly, SameSite=Strict cookie issued by ASP.NET Core
/// cookie authentication — no token is ever exposed to JavaScript.
/// </summary>
[Route("api/auth")]
public class AuthController(IAuthService auth, IOptions<AuthOptions> options, ILogger<AuthController> logger) : ApiControllerBase
{
    public const string ClaimDisplayName = "display_name";

    /// <summary>Validates credentials and starts a session. Failures use one generic message so user names cannot be discovered.</summary>
    [HttpPost("login")]
    [AllowAnonymous]
    [EnableRateLimiting("auth")]
    [ProducesResponseType(typeof(ApiResponse<AuthUserDto>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status423Locked)]
    public async Task<ActionResult<ApiResponse<AuthUserDto>>> Login([FromBody] LoginRequest request, CancellationToken ct)
    {
        var errors = new List<string>();
        if (string.IsNullOrWhiteSpace(request.UserNameOrEmail)) errors.Add("Enter your email or user name.");
        if (string.IsNullOrEmpty(request.Password)) errors.Add("Enter your password.");
        if (errors.Count > 0) throw new ValidationException("Please complete the sign-in form.", errors);

        var result = await auth.ValidateCredentialsAsync(request, ct);
        if (!result.Succeeded)
        {
            var (status, message) = result.Failure switch
            {
                LoginFailure.LockedOut => (StatusCodes.Status423Locked,
                    $"This account is temporarily locked after too many failed attempts. Try again in {Math.Max(1, (int)Math.Ceiling(((result.LockoutEndUtc ?? DateTime.UtcNow) - DateTime.UtcNow).TotalMinutes))} minute(s) or contact your administrator."),
                LoginFailure.Inactive => (StatusCodes.Status403Forbidden, "This account is disabled. Contact your administrator."),
                _ => (StatusCodes.Status401Unauthorized, "Invalid email/user name or password."),
            };
            var body = ApiResponse<object>.Fail(message);
            body.TraceId = HttpContext.TraceIdentifier;
            return StatusCode(status, body);
        }

        var user = result.User!;
        var o = options.Value;
        var identity = new ClaimsIdentity(
        [
            new Claim(ClaimTypes.NameIdentifier, user.Id.ToString()),
            new Claim(ClaimTypes.Name, user.UserName),
            new Claim(ClaimTypes.Email, user.Email),
            new Claim(ClaimTypes.Role, user.Role),
            new Claim(ClaimDisplayName, user.DisplayName),
        ], CookieAuthenticationDefaults.AuthenticationScheme);
        await HttpContext.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme, new ClaimsPrincipal(identity), new AuthenticationProperties
        {
            // Remember me = persistent cookie for RememberMeDays; otherwise a browser-session cookie with a sliding idle timeout.
            IsPersistent = request.RememberMe,
            ExpiresUtc = request.RememberMe ? DateTimeOffset.UtcNow.AddDays(o.RememberMeDays) : null,
            AllowRefresh = true,
        });
        return OkResponse(user, "Signed in.");
    }

    /// <summary>Ends the session (clears the cookie).</summary>
    [HttpPost("logout")]
    [AllowAnonymous]
    public async Task<ActionResult<ApiResponse<bool>>> Logout()
    {
        if (User.Identity?.IsAuthenticated == true) logger.LogInformation("User {User} signed out", User.Identity.Name);
        await HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
        return OkResponse(true, "Signed out.");
    }

    /// <summary>The signed-in user, or 401 when there is no valid session.</summary>
    [HttpGet("me")]
    public async Task<ActionResult<ApiResponse<AuthUserDto>>> Me(CancellationToken ct)
    {
        var id = int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var i) ? i : 0;
        var user = await auth.GetActiveUserAsync(id, ct);
        if (user is null)
        {
            await HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
            return Unauthorized(ApiResponse<AuthUserDto>.Fail("Your session is no longer valid."));
        }
        return OkResponse(user);
    }

    /// <summary>Session probe for the SPA: always 200, with the user when a valid session exists.</summary>
    [HttpGet("session")]
    [AllowAnonymous]
    public async Task<ActionResult<ApiResponse<SessionDto>>> Session(CancellationToken ct)
    {
        if (User.Identity?.IsAuthenticated != true) return OkResponse(new SessionDto(false, null));
        var id = int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var i) ? i : 0;
        var user = await auth.GetActiveUserAsync(id, ct);
        if (user is null) await HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
        return OkResponse(new SessionDto(user is not null, user));
    }

    public record SessionDto(bool Authenticated, AuthUserDto? User);

    /// <summary>Public settings for the login page (administrator contact, SSO availability, session policy).</summary>
    [HttpGet("config")]
    [AllowAnonymous]
    public ActionResult<ApiResponse<AuthConfigDto>> Config()
    {
        var o = options.Value;
        return OkResponse(new AuthConfigDto(o.AdminContactEmail, SsoEnabled: false, o.SessionHours, o.RememberMeDays, o.MaxFailedAttempts, o.LockoutMinutes));
    }
}
