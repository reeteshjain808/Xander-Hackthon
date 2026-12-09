using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using ReportingDashboard.Application.Ai;
using ReportingDashboard.Application.Auth;
using ReportingDashboard.Application.Common;
using ReportingDashboard.Application.Reports;
using ReportingDashboard.Application.Services;
using ReportingDashboard.Domain.Entities;
using ReportingDashboard.Infrastructure.Ai;
using ReportingDashboard.Infrastructure.Auth;
using ReportingDashboard.Infrastructure.Exports;
using ReportingDashboard.Infrastructure.Persistence;

namespace ReportingDashboard.Infrastructure;

public static class DependencyInjection
{
    /// <summary>
    /// Database:Provider = SqlServer (default) | InMemory. Connection string "ReportingDb".
    /// Ai:ApiKey falls back to the ANTHROPIC_API_KEY environment variable.
    /// </summary>
    public static IServiceCollection AddReportingInfrastructure(this IServiceCollection services, IConfiguration config)
    {
        var provider = config["Database:Provider"] ?? "SqlServer";
        services.AddDbContext<AppDbContext>(options =>
        {
            if (provider.Equals("InMemory", StringComparison.OrdinalIgnoreCase))
                options.UseInMemoryDatabase(config["Database:InMemoryName"] ?? "ReportingDashboard");
            else
                options.UseSqlServer(config.GetConnectionString("ReportingDb")
                                     ?? throw new InvalidOperationException("Connection string 'ReportingDb' is not configured."),
                    sql => sql.EnableRetryOnFailure(3).CommandTimeout(config.GetValue("Database:CommandTimeoutSeconds", 60)));
        });
        services.AddScoped<IAppDbContext>(sp => sp.GetRequiredService<AppDbContext>());

        services.AddSingleton<IClock, SystemClock>();
        services.AddSingleton<IReportCatalog, ReportCatalog>();
        services.AddSingleton<ILookupCache, LookupCache>();
        services.AddScoped<IDemoDataSeeder>(sp => ActivatorUtilities.CreateInstance<DemoDataSeeder>(sp, config.GetValue("DemoData:InsuredCount", DemoDataSeeder.DefaultInsuredCount)));

        services.AddOptions<AuthOptions>().Bind(config.GetSection(AuthOptions.SectionName));
        services.AddSingleton<IPasswordHasher<AppUser>, PasswordHasher<AppUser>>();
        services.AddScoped<IAuthService, AuthService>();
        services.AddScoped<DemoCredentialsBootstrapper>();

        services.AddScoped<IHistoryService, HistoryService>();
        services.AddScoped<IReportService, ReportService>();
        services.AddScoped<IColumnPreferenceService, ColumnPreferenceService>();
        services.AddScoped<IThemePreferenceService, ThemePreferenceService>();
        services.AddScoped<IDashboardChartService, DashboardChartService>();
        services.AddScoped<IAiSuggestionService, AiSuggestionService>();
        services.AddScoped<ISavedReportService, SavedReportService>();
        services.AddScoped<IDashboardService, DashboardService>();
        services.AddScoped<IReportAnalyticsService, ReportAnalyticsService>();
        services.AddScoped<IReportAiAnalysisService, ReportAiAnalysisService>();
        services.AddScoped<IAiAssistantService, AiAssistantService>();
        services.AddScoped<IExportService, ExportService>();
        services.AddSingleton<IExportWriter, ExcelExportWriter>();
        services.AddSingleton<IExportWriter, PdfExportWriter>();
        services.AddSingleton<IExportWriter, CsvExportWriter>();
        services.AddSingleton<IExportWriter, JsonExportWriter>();
        services.AddSingleton<IExportWriter, HtmlExportWriter>();

        services.AddOptions<AiOptions>()
            .Bind(config.GetSection(AiOptions.SectionName))
            .PostConfigure(o =>
            {
                if (string.IsNullOrWhiteSpace(o.ApiKey)) o.ApiKey = Environment.GetEnvironmentVariable("ANTHROPIC_API_KEY");
            });
        services.AddSingleton<DemoAiProvider>();
        services.AddSingleton(sp =>
        {
            var o = sp.GetRequiredService<IOptions<AiOptions>>().Value;
            return string.IsNullOrWhiteSpace(o.ApiKey) ? null! : ActivatorUtilities.CreateInstance<ClaudeAiProvider>(sp);
        });
        services.AddSingleton<IAiProviderResolver>(sp => new AiProviderResolver(
            sp.GetRequiredService<IOptions<AiOptions>>(),
            string.IsNullOrWhiteSpace(sp.GetRequiredService<IOptions<AiOptions>>().Value.ApiKey) ? null : sp.GetRequiredService<ClaudeAiProvider>(),
            sp.GetRequiredService<DemoAiProvider>()));
        return services;
    }
}
