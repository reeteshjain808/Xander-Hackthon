using System.Net.Http.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging.Abstractions;
using ReportingDashboard.Application.Ai;
using ReportingDashboard.Application.Common;
using ReportingDashboard.Application.Reports;
using ReportingDashboard.Infrastructure.Persistence;

namespace ReportingDashboard.Tests;

public sealed class FixedClock(DateTime today) : IClock
{
    public DateTime Today { get; } = today.Date;
    public DateTime UtcNow => Today.AddHours(12);
}

public sealed class TestUser : ICurrentUser
{
    public string UserName => "test.user";
    public string DisplayName => "Test User";
}

/// <summary>Seeded in-memory database shared by read-only engine tests.</summary>
public sealed class SeededDb : IDisposable
{
    public static readonly DateTime Today = new(2026, 11, 30);
    /// <summary>Smaller than the app default (432) so EF InMemory query evaluation stays fast.</summary>
    public const int InsuredCount = 140;
    public AppDbContext Db { get; }
    public FixedClock Clock { get; } = new(Today);
    public ReportCatalog Catalog { get; } = new();
    public LookupCache Lookups { get; }

    public SeededDb()
    {
        var options = new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase("engine-" + Guid.NewGuid()).Options;
        Db = new AppDbContext(options);
        Db.Database.EnsureCreated();
        Lookups = new LookupCache(Catalog, Clock);
        new DemoDataSeeder(Db, Clock, Lookups, NullLogger<DemoDataSeeder>.Instance, InsuredCount).SeedAsync(false).GetAwaiter().GetResult();
    }

    public async Task<AiCatalogContext> ContextAsync() => new()
    {
        Today = Today,
        Reports = Catalog.All.Select(r => r.Metadata).ToList(),
        Lookups = await Lookups.GetAsync(Db, CancellationToken.None),
    };

    public void Dispose() => Db.Dispose();
}

/// <summary>API host using the InMemory provider and a fixed clock; each factory gets its own database.</summary>
public sealed class ApiFactory : WebApplicationFactory<Program>
{
    /// <summary>Test-only password given to the seeded demo accounts in this in-memory database.</summary>
    public const string TestPassword = "Test-Only-Pa55word!";
    private readonly string _dbName = "api-" + Guid.NewGuid();

    /// <summary>A client with a signed-in session cookie (the client keeps cookies between requests).</summary>
    public HttpClient CreateAuthenticatedClient(string userName = "demo.user")
    {
        var client = CreateClient();
        var res = client.PostAsJsonAsync("/api/auth/login", new { userNameOrEmail = userName, password = TestPassword }).GetAwaiter().GetResult();
        res.EnsureSuccessStatusCode();
        return client;
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Testing");
        builder.UseSetting("Database:Provider", "InMemory");
        builder.UseSetting("Database:InMemoryName", _dbName);
        builder.UseSetting("Ai:Provider", "demo");
        builder.UseSetting("RateLimits:AiPerMinute", "1000");
        builder.UseSetting("DemoData:InsuredCount", SeededDb.InsuredCount.ToString());
        builder.UseSetting("Auth:DemoUserPassword", TestPassword);
        builder.UseSetting("RateLimits:LoginPerMinute", "1000");
        builder.ConfigureServices(services =>
        {
            services.RemoveAll<IClock>();
            services.AddSingleton<IClock>(new FixedClock(SeededDb.Today));
        });
    }
}
