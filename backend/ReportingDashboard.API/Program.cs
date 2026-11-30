using System.Security.Claims;
using System.Text.Json.Serialization;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using ReportingDashboard.API.Infrastructure;
using ReportingDashboard.Application.Auth;
using ReportingDashboard.Application.Common;
using ReportingDashboard.Infrastructure;
using ReportingDashboard.Infrastructure.Auth;
using ReportingDashboard.Infrastructure.Persistence;

var builder = WebApplication.CreateBuilder(args);

builder.Services
    .AddControllers()
    .AddJsonOptions(o =>
    {
        o.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter());
        o.JsonSerializerOptions.DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull;
    })
    .ConfigureApiBehaviorOptions(o =>
    {
        // Model-binding errors use the same envelope as everything else.
        o.InvalidModelStateResponseFactory = ctx =>
        {
            var errors = ctx.ModelState.Where(e => e.Value?.Errors.Count > 0)
                .SelectMany(e => e.Value!.Errors.Select(x => string.IsNullOrEmpty(e.Key) ? x.ErrorMessage : $"{e.Key}: {x.ErrorMessage}"));
            var response = ApiResponse<object>.Fail("The request is invalid.", errors);
            response.TraceId = ctx.HttpContext.TraceIdentifier;
            return new BadRequestObjectResult(response);
        };
    });

builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(c =>
{
    c.SwaggerDoc("v1", new() { Title = "AI Reporting Dashboard API", Version = "v1", Description = "Reports, safe structured queries, exports, column preferences and AI-assisted querying." });
    var xml = Path.Combine(AppContext.BaseDirectory, "ReportingDashboard.API.xml");
    if (File.Exists(xml)) c.IncludeXmlComments(xml);
});

builder.Services.AddHttpContextAccessor();
builder.Services.AddScoped<ICurrentUser, ClaimsCurrentUser>();

// ---- Authentication: encrypted HttpOnly cookie session (no token reachable from JavaScript) ----
var authSection = builder.Configuration.GetSection(AuthOptions.SectionName);
builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
    .AddCookie(o =>
    {
        o.Cookie.Name = "rd.session";
        o.Cookie.HttpOnly = true;
        o.Cookie.SameSite = SameSiteMode.Strict; // also the CSRF defence: the cookie is never sent on cross-site requests
        // Secure (HTTPS-only) in Production. Auth:CookieSecurePolicy=SameAsRequest is an explicit opt-out for intranet
        // sites served over plain HTTP (the cookie then travels unencrypted on that network).
        o.Cookie.SecurePolicy = authSection.GetValue<CookieSecurePolicy?>("CookieSecurePolicy")
            ?? (builder.Environment.IsProduction() ? CookieSecurePolicy.Always : CookieSecurePolicy.SameAsRequest);
        o.ExpireTimeSpan = TimeSpan.FromHours(authSection.GetValue("SessionHours", 8));
        o.SlidingExpiration = true;
        // APIs answer 401/403 instead of redirecting to a login page.
        o.Events.OnRedirectToLogin = ctx => { ctx.Response.StatusCode = StatusCodes.Status401Unauthorized; return Task.CompletedTask; };
        o.Events.OnRedirectToAccessDenied = ctx => { ctx.Response.StatusCode = StatusCodes.Status403Forbidden; return Task.CompletedTask; };
        // Reject sessions of users that were disabled, deleted or reset since sign-in.
        o.Events.OnValidatePrincipal = async ctx =>
        {
            var id = int.TryParse(ctx.Principal?.FindFirstValue(ClaimTypes.NameIdentifier), out var i) ? i : 0;
            var auth = ctx.HttpContext.RequestServices.GetRequiredService<IAuthService>();
            var user = await auth.GetActiveUserAsync(id, ctx.HttpContext.RequestAborted);
            if (user is null || !string.Equals(user.UserName, ctx.Principal?.Identity?.Name, StringComparison.Ordinal))
            {
                ctx.RejectPrincipal();
                await ctx.HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
            }
        };
    });
// Every endpoint requires a signed-in user unless it explicitly allows anonymous access.
builder.Services.AddAuthorization(o => o.FallbackPolicy = new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build());
builder.Services.AddExceptionHandler<GlobalExceptionHandler>();
builder.Services.AddProblemDetails();
builder.Services.AddReportingInfrastructure(builder.Configuration);
builder.Services.AddHealthChecks().AddDbContextCheck<AppDbContext>("database");

var origins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? ["http://localhost:4200"];
builder.Services.AddCors(o => o.AddPolicy("frontend", p => p
    .WithOrigins(origins)
    .AllowAnyHeader()
    .WithMethods("GET", "POST", "PUT", "DELETE")
    .WithExposedHeaders("Content-Disposition", "X-Export-Rows")));

builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    o.AddFixedWindowLimiter("ai", w => { w.PermitLimit = builder.Configuration.GetValue("RateLimits:AiPerMinute", 40); w.Window = TimeSpan.FromMinutes(1); w.QueueLimit = 0; });
    o.AddFixedWindowLimiter("admin", w => { w.PermitLimit = 5; w.Window = TimeSpan.FromMinutes(1); w.QueueLimit = 0; });
    // Sign-in attempts per client IP (on top of per-account lockout).
    o.AddPolicy("auth", ctx => RateLimitPartition.GetFixedWindowLimiter(ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = builder.Configuration.GetValue("RateLimits:LoginPerMinute", 10), Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
});

var app = builder.Build();

app.UseExceptionHandler();
// Hosted under a sub-path (e.g. https://host/Reportinsights). IIS sets the path base automatically for an IIS
// application; App:PathBase sets it explicitly (reverse proxies, local testing).
var configuredPathBase = app.Configuration["App:PathBase"];
if (!string.IsNullOrWhiteSpace(configuredPathBase))
{
    app.UsePathBase("/" + configuredPathBase.Trim('/'));
    app.UseRouting();
}
if (app.Environment.IsDevelopment() || app.Configuration.GetValue("Swagger:Enabled", true))
{
    app.UseSwagger();
    app.UseSwaggerUI(c =>
    {
        c.SwaggerEndpoint("v1/swagger.json", "AI Reporting Dashboard API v1"); // relative: works under any path base
        c.DocumentTitle = "AI Reporting Dashboard API";
    });
}
app.Use(async (ctx, next) =>
{
    ctx.Response.Headers["X-Content-Type-Options"] = "nosniff";
    ctx.Response.Headers["Referrer-Policy"] = "no-referrer";
    await next();
});
// Packaged build: the compiled Angular app is published into wwwroot and served by the API from the same origin.
// The page and its assets are public; every API endpoint still requires a session.
var spaIndex = Path.Combine(app.Environment.WebRootPath ?? Path.Combine(app.Environment.ContentRootPath, "wwwroot"), "index.html");
var serveSpa = File.Exists(spaIndex);
if (serveSpa) app.UseStaticFiles();
app.UseCors("frontend");
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();
app.MapControllers();
app.MapHealthChecks("/api/health").AllowAnonymous();
if (serveSpa)
{
    app.MapFallback("/api/{**rest}", () => Results.NotFound()).AllowAnonymous(); // unknown API paths stay 404, not the page
    // Client-side routes (/login, /dashboard, …) get index.html with <base href> set to where the app is hosted, so its
    // scripts, styles and API calls resolve under the sub-path (e.g. /Reportinsights/) instead of the site root.
    var indexHtml = File.ReadAllText(spaIndex);
    app.MapFallback("{*path:nonfile}", (HttpContext ctx) =>
    {
        var baseHref = System.Text.Encodings.Web.HtmlEncoder.Default.Encode($"{ctx.Request.PathBase}/");
        ctx.Response.Headers.CacheControl = "no-cache"; // always pick up the newest build's hashed file names
        return Results.Content(indexHtml.Replace("<base href=\"/\">", $"<base href=\"{baseHref}\">"), "text/html; charset=utf-8");
    }).AllowAnonymous();
}
else
{
    app.MapGet("/", () => Results.Redirect("/swagger")).ExcludeFromDescription().AllowAnonymous();
}

await InitializeDatabaseAsync(app);
app.Run();

static async Task InitializeDatabaseAsync(WebApplication app)
{
    using var scope = app.Services.CreateScope();
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    var logger = scope.ServiceProvider.GetRequiredService<ILogger<Program>>();
    try
    {
        if (db.Database.IsRelational())
        {
            logger.LogInformation("Applying EF Core migrations…");
            await db.Database.MigrateAsync();
        }
        else
        {
            await db.Database.EnsureCreatedAsync();
        }
    }
    catch (Exception ex) when (db.Database.IsRelational())
    {
        // Under IIS this surfaces as "HTTP Error 500.30"; say plainly what could not be reached (never the password).
        var cs = new Microsoft.Data.SqlClient.SqlConnectionStringBuilder(db.Database.GetConnectionString());
        var who = cs.IntegratedSecurity ? $"Windows account '{Environment.UserDomainName}\\{Environment.UserName}'" : $"SQL login '{cs.UserID}'";
        logger.LogCritical(ex,
            "Cannot open the database '{Database}' on server '{Server}' as {Account}. Set ConnectionStrings__ReportingDb to a SQL Server " +
            "this account can reach (LocalDB does not work under IIS) or Database__Provider=InMemory. See README.txt / IIS-DEPLOYMENT.txt.",
            cs.InitialCatalog, cs.DataSource, who);
        throw;
    }
    if (app.Configuration.GetValue("Database:SeedOnStartup", true))
        await scope.ServiceProvider.GetRequiredService<IDemoDataSeeder>().SeedAsync(reset: false);
    await scope.ServiceProvider.GetRequiredService<DemoCredentialsBootstrapper>().EnsureAsync();
}

/// <summary>Exposed for WebApplicationFactory integration tests.</summary>
public partial class Program;
