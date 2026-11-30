using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using ReportingDashboard.Domain.Entities;
using ReportingDashboard.Infrastructure.Persistence;
using Xunit;

namespace ReportingDashboard.Tests;

/// <summary>Authentication against the real API pipeline (cookie auth, hashing, lockout, authorization).</summary>
public class AuthTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static object Creds(string user, string password, bool remember = false) => new { userNameOrEmail = user, password, rememberMe = remember };

    private static async Task<JsonNode> Body(HttpResponseMessage res) => JsonNode.Parse(await res.Content.ReadAsStringAsync())!;

    [Fact]
    public async Task Protected_endpoints_require_a_session()
    {
        var anon = factory.CreateClient();
        foreach (var url in new[] { "/api/reports", "/api/dashboard/summary", "/api/reports/compliance/analytics", "/api/history", "/api/auth/me" })
            Assert.Equal(HttpStatusCode.Unauthorized, (await anon.GetAsync(url)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.PostAsJsonAsync("/api/ai/query", new { text = "Find non-compliant vendors" })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.PostAsJsonAsync("/api/reports/compliance/export", new { format = "csv" })).StatusCode);
        // Public endpoints stay reachable.
        Assert.Equal(HttpStatusCode.OK, (await anon.GetAsync("/api/health")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await anon.GetAsync("/api/auth/config")).StatusCode);
        var session = await Body(await anon.GetAsync("/api/auth/session"));
        Assert.False(session["data"]!["authenticated"]!.GetValue<bool>());
    }

    [Fact]
    public async Task Valid_credentials_sign_in_with_user_name_or_email_and_issue_a_secure_cookie()
    {
        var client = factory.CreateClient();
        var res = await client.PostAsJsonAsync("/api/auth/login", Creds("demo.manager", ApiFactory.TestPassword));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var cookie = res.Headers.GetValues("Set-Cookie").Single(c => c.StartsWith("rd.session="));
        Assert.Contains("httponly", cookie, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("samesite=strict", cookie, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("expires=", cookie, StringComparison.OrdinalIgnoreCase); // not remembered -> browser-session cookie

        var me = await Body(await client.GetAsync("/api/auth/me"));
        Assert.Equal("demo.manager", me["data"]!["userName"]!.GetValue<string>());
        Assert.Equal("Manager", me["data"]!["role"]!.GetValue<string>());
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/reports")).StatusCode);

        var byEmail = await factory.CreateClient().PostAsJsonAsync("/api/auth/login", Creds("DEMO.ANALYST@example.com", ApiFactory.TestPassword));
        Assert.Equal(HttpStatusCode.OK, byEmail.StatusCode);
    }

    [Fact]
    public async Task Remember_me_issues_a_persistent_cookie()
    {
        var res = await factory.CreateClient().PostAsJsonAsync("/api/auth/login", Creds("demo.user", ApiFactory.TestPassword, remember: true));
        var cookie = res.Headers.GetValues("Set-Cookie").Single(c => c.StartsWith("rd.session="));
        Assert.Contains("expires=", cookie, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task Wrong_password_and_unknown_user_get_the_same_generic_error()
    {
        var client = factory.CreateClient();
        var wrong = await client.PostAsJsonAsync("/api/auth/login", Creds("demo.admin", "not-the-password"));
        var unknown = await client.PostAsJsonAsync("/api/auth/login", Creds("nobody.here", "not-the-password"));
        Assert.Equal(HttpStatusCode.Unauthorized, wrong.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, unknown.StatusCode);
        Assert.Equal((await Body(wrong))["message"]!.GetValue<string>(), (await Body(unknown))["message"]!.GetValue<string>());
        Assert.False(wrong.Headers.Contains("Set-Cookie") && wrong.Headers.GetValues("Set-Cookie").Any(c => c.StartsWith("rd.session=") && !c.Contains("expires=Thu, 01 Jan 1970")));

        var empty = await client.PostAsJsonAsync("/api/auth/login", Creds("", ""));
        Assert.Equal(HttpStatusCode.BadRequest, empty.StatusCode);
    }

    [Fact]
    public async Task Account_locks_after_repeated_failures_then_rejects_even_the_right_password()
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var hasher = scope.ServiceProvider.GetRequiredService<IPasswordHasher<AppUser>>();
        var user = new AppUser { UserName = "lockout.test", DisplayName = "Lockout Test", Email = "lockout.test@example.com", Role = "Analyst" };
        user.PasswordHash = hasher.HashPassword(user, "Correct-Horse-9");
        db.Users.Add(user);
        await db.SaveChangesAsync();

        var client = factory.CreateClient();
        for (var i = 0; i < 4; i++)
            Assert.Equal(HttpStatusCode.Unauthorized, (await client.PostAsJsonAsync("/api/auth/login", Creds("lockout.test", "wrong-" + i))).StatusCode);
        var fifth = await client.PostAsJsonAsync("/api/auth/login", Creds("lockout.test", "wrong-5"));
        Assert.Equal(HttpStatusCode.Locked, fifth.StatusCode);
        Assert.Contains("locked", (await Body(fifth))["message"]!.GetValue<string>());
        Assert.Equal(HttpStatusCode.Locked, (await client.PostAsJsonAsync("/api/auth/login", Creds("lockout.test", "Correct-Horse-9"))).StatusCode);
    }

    [Fact]
    public async Task Disabled_accounts_cannot_sign_in_and_existing_sessions_are_revoked()
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var hasher = scope.ServiceProvider.GetRequiredService<IPasswordHasher<AppUser>>();
        var user = new AppUser { UserName = "disable.test", DisplayName = "Disable Test", Email = "disable.test@example.com", Role = "Analyst" };
        user.PasswordHash = hasher.HashPassword(user, "Correct-Horse-9");
        db.Users.Add(user);
        await db.SaveChangesAsync();

        var client = factory.CreateClient();
        Assert.Equal(HttpStatusCode.OK, (await client.PostAsJsonAsync("/api/auth/login", Creds("disable.test", "Correct-Horse-9"))).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/reports")).StatusCode);

        user.IsActive = false;
        await db.SaveChangesAsync();
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/reports")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await factory.CreateClient().PostAsJsonAsync("/api/auth/login", Creds("disable.test", "Correct-Horse-9"))).StatusCode);
    }

    [Fact]
    public async Task Logout_ends_the_session()
    {
        var client = factory.CreateAuthenticatedClient();
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/reports")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.PostAsJsonAsync("/api/auth/logout", new { })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/reports")).StatusCode);
        Assert.False((await Body(await client.GetAsync("/api/auth/session")))["data"]!["authenticated"]!.GetValue<bool>());
    }

    [Fact]
    public async Task Passwords_are_stored_only_as_salted_hashes()
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var users = await db.Users.Where(u => u.UserName.StartsWith("demo.")).ToListAsync();
        Assert.Equal(3, users.Count);
        Assert.All(users, u =>
        {
            Assert.NotNull(u.PasswordHash);
            Assert.DoesNotContain(ApiFactory.TestPassword, u.PasswordHash);
            Assert.StartsWith("AQAAAA", u.PasswordHash); // ASP.NET Core Identity v3 format (PBKDF2 with per-user salt)
        });
        Assert.Equal(3, users.Select(u => u.PasswordHash).Distinct().Count()); // same password, different salts
    }

    [Fact]
    public async Task Changing_the_configured_demo_password_takes_effect_on_the_next_start()
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var hasher = scope.ServiceProvider.GetRequiredService<IPasswordHasher<AppUser>>();
        var newPassword = "Changed-Test-Pa55!";
        var bootstrapper = new ReportingDashboard.Infrastructure.Auth.DemoCredentialsBootstrapper(db, hasher,
            Microsoft.Extensions.Options.Options.Create(new ReportingDashboard.Application.Auth.AuthOptions { DemoUserPassword = newPassword }),
            Microsoft.Extensions.Logging.Abstractions.NullLogger<ReportingDashboard.Infrastructure.Auth.DemoCredentialsBootstrapper>.Instance);
        try
        {
            await bootstrapper.EnsureAsync();
            Assert.Equal(HttpStatusCode.OK, (await factory.CreateClient().PostAsJsonAsync("/api/auth/login", Creds("demo.admin", newPassword))).StatusCode);
            Assert.Equal(HttpStatusCode.Unauthorized, (await factory.CreateClient().PostAsJsonAsync("/api/auth/login", Creds("demo.admin", ApiFactory.TestPassword))).StatusCode);
        }
        finally
        {
            await new ReportingDashboard.Infrastructure.Auth.DemoCredentialsBootstrapper(db, hasher,
                Microsoft.Extensions.Options.Options.Create(new ReportingDashboard.Application.Auth.AuthOptions { DemoUserPassword = ApiFactory.TestPassword }),
                Microsoft.Extensions.Logging.Abstractions.NullLogger<ReportingDashboard.Infrastructure.Auth.DemoCredentialsBootstrapper>.Instance).EnsureAsync();
        }
    }

    [Fact]
    public async Task Only_administrators_can_reset_demo_data()
    {
        var analyst = factory.CreateAuthenticatedClient("demo.user");
        Assert.Equal(HttpStatusCode.Forbidden, (await analyst.PostAsJsonAsync("/api/admin/demo-data/reset", new { })).StatusCode);
    }

    [Fact]
    public async Task User_data_is_scoped_to_the_signed_in_user()
    {
        var a = factory.CreateAuthenticatedClient("demo.user");
        var b = factory.CreateAuthenticatedClient("demo.manager");
        var created = await Body(await a.PostAsJsonAsync("/api/saved-reports", new { name = "Mine only", reportId = "compliance", query = new { } }));
        var id = created["data"]!["id"]!.GetValue<int>();
        Assert.Equal(HttpStatusCode.NotFound, (await b.GetAsync($"/api/saved-reports/{id}")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await a.GetAsync($"/api/saved-reports/{id}")).StatusCode);
    }
}
