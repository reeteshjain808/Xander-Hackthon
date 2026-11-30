using System.Security.Claims;
using Microsoft.AspNetCore.Diagnostics;
using ReportingDashboard.API.Controllers;
using ReportingDashboard.Application.Common;

namespace ReportingDashboard.API.Infrastructure;

/// <summary>Current user from the authenticated session's claims.</summary>
public sealed class ClaimsCurrentUser(IHttpContextAccessor accessor) : ICurrentUser
{
    private ClaimsPrincipal? Principal => accessor.HttpContext?.User;
    public string UserName => Principal?.Identity?.IsAuthenticated == true ? Principal.Identity.Name ?? "anonymous" : "anonymous";
    public string DisplayName => Principal?.FindFirstValue(AuthController.ClaimDisplayName) ?? UserName;
}

/// <summary>Maps exceptions to the standard <see cref="ApiResponse{T}"/> envelope without leaking internals.</summary>
public sealed class GlobalExceptionHandler(ILogger<GlobalExceptionHandler> logger, IHostEnvironment env) : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(HttpContext context, Exception exception, CancellationToken ct)
    {
        var (status, response) = exception switch
        {
            ValidationException v => (StatusCodes.Status400BadRequest, ApiResponse<object>.Fail(v.Message, v.Errors)),
            NotFoundException n => (StatusCodes.Status404NotFound, ApiResponse<object>.Fail(n.Message)),
            OperationCanceledException => (499, ApiResponse<object>.Fail("The request was cancelled.")),
            BadHttpRequestException b => (StatusCodes.Status400BadRequest, ApiResponse<object>.Fail(b.Message)),
            _ => (StatusCodes.Status500InternalServerError, ApiResponse<object>.Fail(
                "An unexpected error occurred.", env.IsDevelopment() ? [exception.Message] : null)),
        };
        if (status >= 500) logger.LogError(exception, "Unhandled exception for {Method} {Path}", context.Request.Method, context.Request.Path);
        else logger.LogInformation("Request failed with {Status}: {Message}", status, exception.Message);

        response.TraceId = context.TraceIdentifier;
        context.Response.StatusCode = status;
        await context.Response.WriteAsJsonAsync(response, ct);
        return true;
    }
}
