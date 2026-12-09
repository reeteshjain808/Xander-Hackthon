using ReportingDashboard.Application.Common;
using ReportingDashboard.Application.Reports;
using ReportingDashboard.Application.Services;
using Xunit;

namespace ReportingDashboard.Tests;

public class QueryValidationTests
{
    private static readonly DateTime Today = new(2026, 11, 30);
    private readonly ReportCatalog _catalog = new();
    private ReportMetadata Meta(string id) => _catalog.Get(id).Metadata;

    [Fact]
    public void Catalog_has_the_insurance_reports()
    {
        Assert.Equal(["insurance-default", "active-accounts", "compliance", "waived-deficiencies", "vendor-risk"], _catalog.All.Select(r => r.Metadata.Id));
        Assert.All(_catalog.All, r =>
        {
            Assert.NotEmpty(r.Metadata.Kpis);
            Assert.True(r.Metadata.Charts.Count >= 4);
            Assert.NotNull(r.Metadata.BusinessUnitColumn);
            Assert.NotNull(r.Metadata.StatusColumn);
            Assert.False(string.IsNullOrWhiteSpace(r.Metadata.SourceRule));
        });
    }

    [Fact]
    public void Rejects_unknown_fields_and_disallowed_operators()
    {
        var (q, errors) = QueryValidator.Validate(Meta(ReportCatalog.Compliance), new ReportQuery
        {
            Filters =
            [
                new FilterSpec { Field = "password", Operator = "eq", Value = "x" },
                new FilterSpec { Field = "complianceStatus", Operator = "gt", Value = "Compliant" },
                new FilterSpec { Field = "vendorName", Operator = "like", Value = "%" },
            ],
        }, Today);

        Assert.Null(q);
        Assert.Contains(errors, e => e.Contains("Unknown filter field 'password'"));
        Assert.Contains(errors, e => e.Contains("Operator 'gt' is not allowed for field 'complianceStatus'"));
        Assert.Contains(errors, e => e.Contains("Operator 'like'"));
    }

    [Fact]
    public void Enum_values_are_validated_and_normalised_case_insensitively()
    {
        var meta = Meta(ReportCatalog.Compliance);
        var (ok, _) = QueryValidator.ValidateFilter(meta, new FilterSpec { Field = "complianceStatus", Operator = "eq", Value = "non-compliant" }, Today);
        Assert.Equal("Non-Compliant", ok!.Value);

        var (bad, err) = QueryValidator.ValidateFilter(meta, new FilterSpec { Field = "complianceStatus", Operator = "eq", Value = "'; DROP TABLE Insureds;--" }, Today);
        Assert.Null(bad);
        Assert.Contains("not a valid value", err);
    }

    [Theory]
    [InlineData("today", 2026, 11, 30)]
    [InlineData("today+30", 2026, 12, 30)]
    [InlineData("today-1", 2026, 11, 29)]
    [InlineData("startOfMonth", 2026, 11, 1)]
    [InlineData("endOfMonth", 2026, 11, 30)]
    [InlineData("startOfLastMonth", 2026, 10, 1)]
    [InlineData("endOfLastMonth", 2026, 10, 31)]
    [InlineData("startOfNextMonth", 2026, 12, 1)]
    [InlineData("startOfYear", 2026, 1, 1)]
    [InlineData("2027-02-15", 2027, 2, 15)]
    public void Date_tokens_resolve_relative_to_today(string token, int y, int m, int d)
    {
        Assert.True(DateTokens.TryResolve(token, Today, out var value));
        Assert.Equal(new DateTime(y, m, d), value);
    }

    [Fact]
    public void Invalid_dates_and_numbers_are_rejected()
    {
        var meta = Meta(ReportCatalog.InsuranceDefault);
        Assert.NotNull(QueryValidator.ValidateFilter(meta, new FilterSpec { Field = "defaultDate", Operator = "eq", Value = "next tuesday-ish" }, Today).Error);
        Assert.NotNull(QueryValidator.ValidateFilter(meta, new FilterSpec { Field = "requiredAmount", Operator = "gt", Value = "lots" }, Today).Error);
        Assert.Equal(1_000_000m, QueryValidator.ValidateFilter(meta, new FilterSpec { Field = "requiredAmount", Operator = "gte", Value = "$1,000k" }, Today).Filter!.Value);
    }

    [Fact]
    public void Page_size_is_bounded_and_sort_direction_checked()
    {
        var meta = Meta(ReportCatalog.WaivedDeficiencies);
        Assert.Null(QueryValidator.Validate(meta, new ReportQuery { PageSize = 10_000 }, Today).Query);
        Assert.NotNull(QueryValidator.Validate(meta, new ReportQuery { PageSize = 10_000 }, Today, allowLargePage: true).Query);
        Assert.Null(QueryValidator.Validate(meta, new ReportQuery { Sort = [new SortSpec { Field = "addedDate", Direction = "sideways" }] }, Today).Query);
    }

    [Fact]
    public void ValidateOrThrow_raises_validation_exception_with_all_errors()
    {
        var ex = Assert.Throws<ValidationException>(() => QueryValidator.ValidateOrThrow(Meta(ReportCatalog.ActiveAccounts),
            new ReportQuery { Filters = [new FilterSpec { Field = "a", Operator = "eq", Value = "1" }, new FilterSpec { Field = "b", Operator = "eq", Value = "1" }] }, Today));
        Assert.Equal(2, ex.Errors.Count);
    }

    [Fact]
    public void Column_layout_normalisation_keeps_every_column_once_and_clamps_widths()
    {
        var meta = Meta(ReportCatalog.InsuranceDefault);
        var input = new List<ColumnLayoutItem>
        {
            new() { Key = "requiredAmount", Visible = true, Width = 5000, Order = 0 },
            new() { Key = "REQUIREDAMOUNT", Visible = false, Width = 100, Order = 1 },
            new() { Key = "unknown", Visible = true, Width = 100, Order = 2 },
            new() { Key = "carrier", Visible = true, Width = 10, Order = 3 },
        };
        var result = ColumnPreferenceService.Normalize(meta, input);
        Assert.Equal(meta.Columns.Count, result.Count);
        Assert.Equal("requiredAmount", result[0].Key);
        Assert.Equal(ColumnPreferenceService.MaxWidth, result[0].Width);
        Assert.Equal("carrier", result[1].Key);
        Assert.Equal(ColumnPreferenceService.MinWidth, result[1].Width);
        Assert.Equal(2, result.Count(c => c.Visible));
        Assert.Equal(Enumerable.Range(0, result.Count), result.Select(c => c.Order));
    }
}
