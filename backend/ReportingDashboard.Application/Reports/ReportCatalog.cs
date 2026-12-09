using System.Linq.Expressions;
using ReportingDashboard.Application.Common;
using ReportingDashboard.Domain.Entities;

namespace ReportingDashboard.Application.Reports;

public interface IReportCatalog
{
    IReadOnlyList<IReportDefinition> All { get; }
    IReportDefinition Get(string reportId);
    IReportDefinition? Find(string reportId);
}

/// <summary>
/// The insurance reports. Selection rules follow the legacy ODS Pro SSRS reports:
/// <list type="bullet">
/// <item>Insurance Default: InsPolicyMaster.InactSusWho = 'ACC' and today &gt;= InActSusDate + NOTICEPARAM.NCNSDays (by vendor type, else 'All'),
/// joined to InsDeficiency/DeficiencyMaster/major-minor, waiver shown when today is within the waiver dates (spSQLRptDefaultSuppressDef).</item>
/// <item>Active Account: all accounts with their InactSusWho status; "active" = not ARC/CRP (USP_DASHBOARD).</item>
/// <item>Compliance: active accounts; non-compliant when a major deficiency is outstanding and not currently waived (vwVendorsWMajorDefs).</item>
/// <item>Waived Deficiency: InsDeficienciesWaivers with effective/expiry dates, reason code and authoriser.</item>
/// </list>
/// </summary>
public sealed class ReportCatalog : IReportCatalog
{
    public const string InsuranceDefault = "insurance-default", ActiveAccounts = "active-accounts", Compliance = "compliance", WaivedDeficiencies = "waived-deficiencies", VendorRisk = "vendor-risk";

    private readonly List<IReportDefinition> _reports;

    public ReportCatalog()
    {
        _reports = [BuildDefault(), BuildActiveAccounts(), BuildCompliance(), BuildWaivers(), BuildVendorRisk()];
    }

    public IReadOnlyList<IReportDefinition> All => _reports;
    public IReportDefinition? Find(string reportId) => _reports.FirstOrDefault(r => string.Equals(r.Metadata.Id, reportId, StringComparison.OrdinalIgnoreCase));
    public IReportDefinition Get(string reportId) => Find(reportId) ?? throw new NotFoundException($"Report '{reportId}' was not found.");

    // ---- column helpers ----
    private static ColumnDefinition S(string key, string header, int width = 160, bool visible = false, bool lookup = false, params string[] aliases) =>
        new() { Key = key, Header = header, Type = ColumnType.String, DefaultWidth = width, DefaultVisible = visible, Lookup = lookup, Groupable = lookup, Aliases = aliases };
    private static ColumnDefinition E(string key, string header, IReadOnlyList<string> options, int width = 140, bool visible = false, params string[] aliases) =>
        new() { Key = key, Header = header, Type = ColumnType.Enum, Options = options, DefaultWidth = width, DefaultVisible = visible, Groupable = true, Aliases = aliases };
    private static ColumnDefinition D(string key, string header, int width = 130, bool visible = false, bool nullable = false, params string[] aliases) =>
        new() { Key = key, Header = header, Type = ColumnType.Date, DefaultWidth = width, DefaultVisible = visible, Nullable = nullable, Aliases = aliases };
    private static ColumnDefinition C(string key, string header, int width = 130, bool visible = false, params string[] aliases) =>
        new() { Key = key, Header = header, Type = ColumnType.Currency, DefaultWidth = width, DefaultVisible = visible, Aliases = aliases };
    private static ColumnDefinition N(string key, string header, int width = 110, bool visible = false, params string[] aliases) =>
        new() { Key = key, Header = header, Type = ColumnType.Number, DefaultWidth = width, DefaultVisible = visible, Aliases = aliases };
    private static FilterSpec F(string field, string op, string? value = null, string? to = null, List<string>? values = null) =>
        new() { Field = field, Operator = op, Value = value, ValueTo = to, Values = values };

    private static ColumnDefinition BusinessUnitCol(bool visible = true) => S("businessUnit", "Business Unit", 190, visible, true, "business unit", "bu", "division");
    private static ColumnDefinition MasterBuCol() => S("masterBusinessUnit", "Master Business Unit", 180, false, true, "master bu", "region");

    // ------------------------------------------------------------------ Insurance Default

    private static IReportDefinition BuildDefault()
    {
        var meta = new ReportMetadata
        {
            Id = InsuranceDefault,
            Name = "Insurance Default Report",
            Category = "Insurance Compliance",
            Icon = "report",
            Description = "Insureds in default (status ACC) past their notice period, with each outstanding insurance deficiency, producer and waiver status.",
            SourceRule = "Accounts with status ACC where today ≥ status date + notice days (NCNSDays for the vendor type, else 'All'), one row per outstanding deficiency. 'Waived' when today is within a waiver's effective and expiry dates.",
            PrimaryDateColumn = "defaultDate",
            DefaultSortColumn = "daysInDefault",
            DefaultSortDescending = true,
            BusinessUnitColumn = "businessUnit",
            StatusColumn = "defaultStatus",
            Keywords = ["default", "defaults", "insurance default", "in default", "defaulted", "acc"],
            SampleQuestions = ["Find insurance defaults by business unit", "Show defaults with major deficiencies", "Show defaults older than 90 days"],
            Columns =
            [
                S("vendorNumber", "Vendor Number", 130, true, false, "vendor no", "vendor #"),
                S("insuredName", "Insured Name", 230, true, true, "insured", "vendor", "customer"),
                S("insuranceType", "Insurance Type", 170, true, true, "insurance type", "coverage", "line"),
                S("deficiency", "Deficiency", 260, true, true, "deficiency"),
                E("severity", "Major / Minor", ["Major", "Minor"], 120, true, "severity", "major", "minor"),
                E("defaultStatus", "Default Status", ["Open – Major", "Open – Minor", "Waived"], 140, true, "status"),
                D("defaultDate", "Default Date", 120, true, false, "defaulted"),
                new ColumnDefinition { Key = "daysInDefault", Header = "Days in Default", Type = ColumnType.Number, DefaultWidth = 120, DefaultVisible = true, DaysSinceColumn = "defaultDate", Aliases = ["days in default", "older than"], Description = "Days since the account entered default status." },
                BusinessUnitCol(),
                S("producer", "Producer", 180, false, true, "producer", "agent", "broker"),
                S("carrier", "Insurance Carrier", 190, false, true, "carrier", "insurer"),
                S("policyNumber", "Policy Number", 140),
                E("category", "Deficiency Category", ReferenceData.DeficiencyCategories, 160, false, "category"),
                C("requiredAmount", "Required Amount", 130, false, "required"),
                S("actualAmount", "Actual", 130, false, false, "actual"),
                D("deficiencyExpirationDate", "Deficiency Exp. Date", 140, false, true),
                E("waived", "Waived", ["Yes", "No"], 90, false, "waived"),
                S("vendorType", "Vendor Type", 140, false, true, "vendor type"),
                S("customerName", "Customer", 200, false, true, "customer", "client"),
                MasterBuCol(),
                S("city", "City", 120, false, true),
                S("state", "State", 80, false, true),
                S("zip", "Zip", 80),
                S("producerState", "Producer State", 110, false, true),
                N("noticeDays", "Notice Days", 100, false),
            ],
            Kpis =
            [
                new KpiDefinition { Key = "total", Label = "Default records", Icon = "report", Tone = "bad", Description = "Outstanding deficiencies on accounts in default." },
                new KpiDefinition { Key = "vendors", Label = "Insureds in default", Icon = "person_alert", Kind = KpiKind.DistinctCount, Column = "vendorNumber", Tone = "warn" },
                new KpiDefinition { Key = "major", Label = "Open major deficiencies", Icon = "priority_high", Filters = [F("defaultStatus", "eq", "Open – Major")], Tone = "bad" },
                new KpiDefinition { Key = "waived", Label = "Currently waived", Icon = "verified_user", Filters = [F("waived", "eq", "Yes")], Tone = "good" },
                new KpiDefinition { Key = "aged", Label = "In default 90+ days", Icon = "hourglass_bottom", Filters = [F("daysInDefault", "gte", "90")], Tone = "warn" },
            ],
            Charts =
            [
                new ChartDefinition { Key = "byType", Title = "Defaults by insurance type", Type = "bar", Column = "insuranceType" },
                new ChartDefinition { Key = "byStatus", Title = "Default status distribution", Type = "donut", Column = "defaultStatus" },
                new ChartDefinition { Key = "monthly", Title = "Monthly default trend", Type = "line", Kind = ChartKind.Monthly, Column = "defaultDate", MetricLabel = "Default records" },
                new ChartDefinition { Key = "byBu", Title = "Defaults by business unit", Type = "hbar", Column = "businessUnit", Top = 12 },
                new ChartDefinition { Key = "byCarrier", Title = "Defaults by insurance carrier", Type = "hbar", Column = "carrier", Top = 12 },
                new ChartDefinition { Key = "byInsured", Title = "Top insureds by default records", Type = "hbar", Column = "insuredName", Top = 10 },
            ],
        };
        return new ReportDefinition<DefaultRow>(meta, (db, today) =>
            db.Deficiencies
                .Where(d => d.Insured!.StatusCode == AccountStatusCodes.Default && d.Insured.StatusDate != null
                            && d.Insured.StatusDate.Value.AddDays((double)(
                                db.NoticeParams.Where(n => n.VendorType == d.Insured.VendorType).Select(n => (int?)n.NcnsDays).FirstOrDefault()
                                ?? db.NoticeParams.Where(n => n.VendorType == "All").Select(n => (int?)n.NcnsDays).FirstOrDefault() ?? 0)) <= today)
                .Select(d => new DefaultRow
                {
                    Id = d.Id,
                    VendorNumber = d.Insured!.VendorNumber,
                    InsuredName = d.Insured.Name,
                    City = d.Insured.City,
                    State = d.Insured.State,
                    Zip = d.Insured.Zip,
                    VendorType = d.Insured.VendorType,
                    CustomerName = d.Insured.Customer!.Name,
                    InsuranceType = d.InsuranceType,
                    PolicyNumber = d.PolicyNumber,
                    Carrier = d.Insured.Policies.Where(p => p.InsuranceType == d.InsuranceType).Select(p => p.Carrier!.Name).FirstOrDefault() ?? "Not on file",
                    Deficiency = d.DeficiencyMaster!.Name,
                    Category = d.DeficiencyMaster.Category,
                    Severity = d.DeficiencyMaster.Severity,
                    RequiredAmount = d.RequiredAmount ?? 0,
                    ActualAmount = d.ActualText,
                    DeficiencyExpirationDate = d.ExpirationDate,
                    Producer = d.Producer != null ? d.Producer.Name : d.Insured.Producer!.Name,
                    ProducerState = d.Producer != null ? d.Producer.State : d.Insured.Producer!.State,
                    BusinessUnit = d.Insured.BusinessUnit!.Name,
                    MasterBusinessUnit = d.Insured.BusinessUnit.MasterBusinessUnit != null ? d.Insured.BusinessUnit.MasterBusinessUnit.Name : d.Insured.BusinessUnit.Name,
                    DefaultDate = d.Insured.StatusDate!.Value,
                    Waived = d.Waivers.Any(w => w.EffectiveDate <= today && w.ExpirationDate >= today) ? "Yes" : "No",
                    DefaultStatus = d.Waivers.Any(w => w.EffectiveDate <= today && w.ExpirationDate >= today) ? "Waived"
                        : d.DeficiencyMaster.Severity == "Major" ? "Open – Major" : "Open – Minor",
                    NoticeDays = db.NoticeParams.Where(n => n.VendorType == d.Insured.VendorType).Select(n => (int?)n.NcnsDays).FirstOrDefault()
                                 ?? db.NoticeParams.Where(n => n.VendorType == "All").Select(n => (int?)n.NcnsDays).FirstOrDefault() ?? 0,
                }),
            (row, today) => row.DaysInDefault = (int)(today.Date - row.DefaultDate.Date).TotalDays);
    }

    // ------------------------------------------------------------------ Active Account

    private static IReportDefinition BuildActiveAccounts()
    {
        var meta = new ReportMetadata
        {
            Id = ActiveAccounts,
            Name = "Active Account Report",
            Category = "Accounts",
            Icon = "account_balance",
            Description = "Insured vendor accounts with their account status, customer, business unit, producer and compliance.",
            SourceRule = "All insured accounts with their legacy status (InactSusWho): blank = Active, ACC = Default, RFR = Referral, PND = Pending, ARC/CRP = Inactive. 'Active accounts' are those not ARC/CRP.",
            PrimaryDateColumn = "activationDate",
            DefaultSortColumn = "activationDate",
            DefaultSortDescending = true,
            BusinessUnitColumn = "businessUnit",
            StatusColumn = "accountStatus",
            Keywords = ["account", "accounts", "active account", "active accounts", "inactive", "referral", "pending", "activation", "activated"],
            SampleQuestions = ["Show all active accounts", "Show accounts activated this month", "Show inactive accounts in Construction Services"],
            Columns =
            [
                S("vendorNumber", "Vendor Number", 130, true, false, "vendor no", "account number"),
                S("insuredName", "Insured / Account", 230, true, true, "insured", "account", "vendor"),
                S("customerName", "Customer", 200, true, true, "customer", "client"),
                E("accountStatus", "Account Status", AccountStatusCodes.Labels, 130, true, "status"),
                BusinessUnitCol(),
                D("activationDate", "Activation Date", 130, true, false, "activated", "activation", "created"),
                E("complianceStatus", "Compliance", ComplianceLabels.All, 130, true, "compliance"),
                N("openDeficiencies", "Open Deficiencies", 130, true, "deficiencies"),
                S("vendorType", "Vendor Type", 140, false, true, "vendor type"),
                S("statusCode", "Status Code", 100, false, false, "code"),
                D("statusDate", "Status Date", 120, false, true),
                S("producer", "Producer", 180, false, true, "producer", "agent"),
                D("coverageExpiration", "Earliest Coverage Exp.", 150, false, false, "coverage expiration"),
                N("policyCount", "Policies on File", 120, false),
                E("riskClass", "Risk Class", ReferenceData.RiskClasses, 110, false, "risk"),
                MasterBuCol(),
                S("city", "City", 120, false, true),
                S("state", "State", 80, false, true),
            ],
            Kpis =
            [
                new KpiDefinition { Key = "active", Label = "Active accounts", Icon = "how_to_reg", Filters = [F("accountStatus", "in", values: ["Active", "Default", "Referral", "Pending"])], Tone = "good", Description = "Accounts not in ARC/CRP status (legacy definition)." },
                new KpiDefinition { Key = "total", Label = "Total accounts", Icon = "groups" },
                new KpiDefinition { Key = "default", Label = "In default", Icon = "report", Filters = [F("accountStatus", "eq", "Default")], Tone = "bad" },
                new KpiDefinition { Key = "inactive", Label = "Inactive", Icon = "person_off", Filters = [F("accountStatus", "eq", "Inactive")], Tone = "neutral" },
                new KpiDefinition { Key = "newThisMonth", Label = "Activated this month", Icon = "fiber_new", Filters = [F("activationDate", "between", "startOfMonth", "endOfMonth")], Tone = "info" },
            ],
            Charts =
            [
                new ChartDefinition { Key = "byBu", Title = "Accounts by business unit", Type = "bar", Column = "businessUnit", Top = 12 },
                new ChartDefinition { Key = "byStatus", Title = "Account status distribution", Type = "donut", Column = "accountStatus" },
                new ChartDefinition { Key = "monthly", Title = "Monthly account activations", Type = "line", Kind = ChartKind.Monthly, Column = "activationDate", MetricLabel = "Activations" },
                new ChartDefinition { Key = "byCustomer", Title = "Accounts by customer", Type = "hbar", Column = "customerName", Top = 10 },
            ],
        };
        return new ReportDefinition<AccountRow>(meta, (db, today) => db.Insureds.Select(i => new AccountRow
        {
            Id = i.Id,
            VendorNumber = i.VendorNumber,
            InsuredName = i.Name,
            CustomerName = i.Customer!.Name,
            VendorType = i.VendorType,
            StatusCode = i.StatusCode == "" ? "(none)" : i.StatusCode,
            AccountStatus = i.StatusCode == AccountStatusCodes.Active ? AccountStatusCodes.ActiveLabel
                : i.StatusCode == AccountStatusCodes.Default ? AccountStatusCodes.DefaultLabel
                : i.StatusCode == AccountStatusCodes.Referral ? AccountStatusCodes.ReferralLabel
                : i.StatusCode == AccountStatusCodes.Pending ? AccountStatusCodes.PendingLabel
                : AccountStatusCodes.InactiveLabel,
            StatusDate = i.StatusDate,
            ActivationDate = i.ActivationDate,
            BusinessUnit = i.BusinessUnit!.Name,
            MasterBusinessUnit = i.BusinessUnit.MasterBusinessUnit != null ? i.BusinessUnit.MasterBusinessUnit.Name : i.BusinessUnit.Name,
            Producer = i.Producer!.Name,
            City = i.City,
            State = i.State,
            RiskClass = i.RiskClass,
            ComplianceStatus = i.Deficiencies.Any(d => d.DeficiencyMaster!.Severity == "Major" && !d.Waivers.Any(w => w.EffectiveDate <= today && w.ExpirationDate >= today))
                ? ComplianceLabels.NonCompliant : ComplianceLabels.Compliant,
            OpenDeficiencies = i.Deficiencies.Count(d => !d.Waivers.Any(w => w.EffectiveDate <= today && w.ExpirationDate >= today)),
            CoverageExpiration = i.Policies.Min(p => (DateTime?)p.ExpirationDate) ?? i.ActivationDate,
            PolicyCount = i.Policies.Count,
        }));
    }

    // ------------------------------------------------------------------ Compliance

    private static IReportDefinition BuildCompliance()
    {
        var meta = new ReportMetadata
        {
            Id = Compliance,
            Name = "Compliance Report",
            Category = "Insurance Compliance",
            Icon = "gpp_maybe",
            Description = "Vendor insurance compliance for active accounts: outstanding and waived deficiencies, certificate expirations and risk.",
            SourceRule = "Active accounts (not ARC/CRP). A vendor is Non-Compliant when it has at least one Major deficiency that is not currently waived; waived deficiencies are suppressed.",
            PrimaryDateColumn = "lastReviewedDate",
            DefaultSortColumn = "outstandingDeficiencies",
            DefaultSortDescending = true,
            BusinessUnitColumn = "businessUnit",
            StatusColumn = "complianceStatus",
            Keywords = ["compliance", "compliant", "non-compliant", "noncompliant", "vendor", "vendors", "certificate", "certificates", "coi", "out of compliance"],
            SampleQuestions = ["Find non-compliant vendors", "Show certificates expiring within 30 days", "Compare compliance across business units"],
            Columns =
            [
                S("vendorNumber", "Vendor Number", 130, true, false, "vendor no"),
                S("vendorName", "Vendor Name", 230, true, true, "vendor", "insured", "subcontractor"),
                E("complianceStatus", "Compliance Status", ComplianceLabels.All, 150, true, "compliance", "status"),
                N("outstandingDeficiencies", "Outstanding Deficiencies", 160, true, "outstanding", "deficiencies"),
                N("majorDeficiencies", "Major Deficiencies", 140, true, "major"),
                D("certificateExpiration", "Certificate Expiration", 150, true, false, "expiration", "expiring", "certificate"),
                new ColumnDefinition { Key = "daysToExpiration", Header = "Days to Expiration", Type = ColumnType.Number, DefaultWidth = 130, DefaultVisible = true, DaysUntilColumn = "certificateExpiration", Aliases = ["days to expiration", "expiring within"], Description = "Days until the earliest certificate on file expires (negative = expired)." },
                BusinessUnitCol(),
                N("waivedDeficiencies", "Waived Deficiencies", 140, false, "waived"),
                new ColumnDefinition { Key = "deficiencyCategories", Header = "Deficiency Categories", Type = ColumnType.String, DefaultWidth = 260, Searchable = false, Sortable = false, Aliases = ["category", "categories"], Description = "Categories of the vendor's outstanding (not waived) deficiencies." },
                S("customerName", "Customer", 200, false, true, "customer", "client"),
                S("vendorType", "Vendor Type", 140, false, true, "vendor type", "trade"),
                E("accountStatus", "Account Status", [AccountStatusCodes.ActiveLabel, AccountStatusCodes.DefaultLabel, AccountStatusCodes.ReferralLabel, AccountStatusCodes.PendingLabel], 130, false),
                D("lastReviewedDate", "Last Reviewed", 130, false, false, "reviewed"),
                E("riskClass", "Risk Class", ReferenceData.RiskClasses, 110, false, "risk"),
                MasterBuCol(),
                S("state", "State", 80, false, true),
            ],
            Kpis =
            [
                new KpiDefinition { Key = "total", Label = "Total vendors", Icon = "storefront" },
                new KpiDefinition { Key = "compliant", Label = "Compliant vendors", Icon = "verified", Filters = [F("complianceStatus", "eq", "Compliant")], Tone = "good" },
                new KpiDefinition { Key = "nonCompliant", Label = "Non-compliant vendors", Icon = "gpp_bad", Filters = [F("complianceStatus", "eq", "Non-Compliant")], Tone = "bad" },
                new KpiDefinition { Key = "pct", Label = "Compliance rate", Icon = "percent", Kind = KpiKind.Percent, Filters = [F("complianceStatus", "eq", "Compliant")], Format = "percent", Tone = "info" },
                new KpiDefinition { Key = "outstanding", Label = "Outstanding deficiencies", Icon = "assignment_late", Kind = KpiKind.Sum, Column = "outstandingDeficiencies", Filters = [F("outstandingDeficiencies", "gt", "0")], Tone = "warn" },
                new KpiDefinition { Key = "expiring", Label = "Certificates expiring ≤ 30 days", Icon = "event", Filters = [F("daysToExpiration", "between", "0", "30")], Tone = "warn" },
            ],
            Charts =
            [
                new ChartDefinition { Key = "byStatus", Title = "Compliance distribution", Type = "donut", Column = "complianceStatus" },
                new ChartDefinition { Key = "byBu", Title = "Compliance by business unit", Type = "bar", Kind = ChartKind.Custom, Column = "businessUnit" },
                new ChartDefinition { Key = "monthly", Title = "Monthly compliance rate", Type = "line", Kind = ChartKind.Custom, MetricLabel = "% compliant", Description = "From monthly compliance snapshots (status history) of the vendors in this view." },
                new ChartDefinition { Key = "byCategory", Title = "Outstanding deficiencies by category", Type = "bar", Kind = ChartKind.Custom, Column = "deficiencyCategories" },
                new ChartDefinition { Key = "topVendors", Title = "Top vendors by outstanding deficiencies", Type = "hbar", Column = "vendorName", MetricColumn = "outstandingDeficiencies", MetricLabel = "Outstanding deficiencies", Top = 10 },
            ],
        };
        return new ReportDefinition<ComplianceRow>(meta, (db, today) => db.Insureds
            .Where(i => i.StatusCode != AccountStatusCodes.Archived && i.StatusCode != AccountStatusCodes.Crp)
            .Select(i => new ComplianceRow
            {
                Id = i.Id,
                VendorNumber = i.VendorNumber,
                VendorName = i.Name,
                VendorType = i.VendorType,
                CustomerName = i.Customer!.Name,
                BusinessUnit = i.BusinessUnit!.Name,
                MasterBusinessUnit = i.BusinessUnit.MasterBusinessUnit != null ? i.BusinessUnit.MasterBusinessUnit.Name : i.BusinessUnit.Name,
                ComplianceStatus = i.Deficiencies.Any(d => d.DeficiencyMaster!.Severity == "Major" && !d.Waivers.Any(w => w.EffectiveDate <= today && w.ExpirationDate >= today))
                    ? ComplianceLabels.NonCompliant : ComplianceLabels.Compliant,
                OutstandingDeficiencies = i.Deficiencies.Count(d => !d.Waivers.Any(w => w.EffectiveDate <= today && w.ExpirationDate >= today)),
                MajorDeficiencies = i.Deficiencies.Count(d => d.DeficiencyMaster!.Severity == "Major" && !d.Waivers.Any(w => w.EffectiveDate <= today && w.ExpirationDate >= today)),
                WaivedDeficiencies = i.Deficiencies.Count(d => d.Waivers.Any(w => w.EffectiveDate <= today && w.ExpirationDate >= today)),
                DeficiencyCategories = string.Join(", ", i.Deficiencies
                    .Where(d => !d.Waivers.Any(w => w.EffectiveDate <= today && w.ExpirationDate >= today))
                    .Select(d => d.DeficiencyMaster!.Category).Distinct()),
                CertificateExpiration = i.Policies.Min(p => (DateTime?)p.ExpirationDate) ?? today,
                AccountStatus = i.StatusCode == AccountStatusCodes.Active ? AccountStatusCodes.ActiveLabel
                    : i.StatusCode == AccountStatusCodes.Default ? AccountStatusCodes.DefaultLabel
                    : i.StatusCode == AccountStatusCodes.Referral ? AccountStatusCodes.ReferralLabel : AccountStatusCodes.PendingLabel,
                LastReviewedDate = i.LastReviewedDate,
                RiskClass = i.RiskClass,
                State = i.State,
            }),
            (row, today) => row.DaysToExpiration = (int)(row.CertificateExpiration.Date - today.Date).TotalDays,
            new Dictionary<string, Func<IAppDbContext, DateTime, ValidatedFilter, Expression<Func<ComplianceRow, bool>>>>
            {
                // Filter on the aggregated category list as a correlated EXISTS so it works on every EF provider.
                ["deficiencyCategories"] = CategoryFilter,
            });
    }

    private static Expression<Func<ComplianceRow, bool>> CategoryFilter(IAppDbContext db, DateTime today, ValidatedFilter f)
    {
        var values = (f.Values?.Select(v => v.ToString()!) ?? [f.Value?.ToString() ?? ""]).ToList();
        var term = values[0].ToLowerInvariant();
        return f.Operator switch
        {
            FilterOperators.IsEmpty => r => !db.Deficiencies.Any(d => d.InsuredId == r.Id && !d.Waivers.Any(w => w.EffectiveDate <= today && w.ExpirationDate >= today)),
            FilterOperators.IsNotEmpty => r => db.Deficiencies.Any(d => d.InsuredId == r.Id && !d.Waivers.Any(w => w.EffectiveDate <= today && w.ExpirationDate >= today)),
            FilterOperators.In => r => db.Deficiencies.Any(d => d.InsuredId == r.Id && values.Contains(d.DeficiencyMaster!.Category) && !d.Waivers.Any(w => w.EffectiveDate <= today && w.ExpirationDate >= today)),
            FilterOperators.Eq => r => db.Deficiencies.Any(d => d.InsuredId == r.Id && d.DeficiencyMaster!.Category.ToLower() == term && !d.Waivers.Any(w => w.EffectiveDate <= today && w.ExpirationDate >= today)),
            FilterOperators.Neq => r => !db.Deficiencies.Any(d => d.InsuredId == r.Id && d.DeficiencyMaster!.Category.ToLower() == term && !d.Waivers.Any(w => w.EffectiveDate <= today && w.ExpirationDate >= today)),
            _ => r => db.Deficiencies.Any(d => d.InsuredId == r.Id && d.DeficiencyMaster!.Category.ToLower().Contains(term) && !d.Waivers.Any(w => w.EffectiveDate <= today && w.ExpirationDate >= today)),
        };
    }

    // ------------------------------------------------------------------ Waived Deficiency

    private static IReportDefinition BuildWaivers()
    {
        var meta = new ReportMetadata
        {
            Id = WaivedDeficiencies,
            Name = "Waived Deficiency Report",
            Category = "Insurance Compliance",
            Icon = "verified_user",
            Description = "Deficiency waivers: vendor, deficiency, waiver period, reason code, authoriser and remarks.",
            SourceRule = "All deficiency waivers. Waiver status: Active when today is between the effective and expiry dates, Future when not yet effective, Expired after the expiry date.",
            PrimaryDateColumn = "addedDate",
            DefaultSortColumn = "addedDate",
            DefaultSortDescending = true,
            BusinessUnitColumn = "businessUnit",
            StatusColumn = "waiverStatus",
            Keywords = ["waiver", "waivers", "waived", "waived deficiency", "waived deficiencies", "waive"],
            SampleQuestions = ["Show all waived deficiencies", "Show waivers expiring within 30 days", "Show expired waivers by business unit"],
            Columns =
            [
                S("vendorNumber", "Vendor Number", 130, true, false, "vendor no"),
                S("vendorName", "Vendor Name", 220, true, true, "vendor", "insured"),
                S("deficiency", "Deficiency", 250, true, true, "deficiency"),
                E("category", "Category", ReferenceData.DeficiencyCategories, 150, true, "category"),
                E("waiverStatus", "Waiver Status", WaiverStatuses.All, 120, true, "status"),
                D("effectiveDate", "Waiver Effective", 130, true, false, "effective"),
                D("expirationDate", "Waiver Expires", 130, true, false, "expires", "expiring", "expiration"),
                S("reasonCode", "Reason Code", 120, true, true, "reason"),
                BusinessUnitCol(),
                new ColumnDefinition { Key = "daysUntilExpiry", Header = "Days Until Expiry", Type = ColumnType.Number, DefaultWidth = 130, DefaultVisible = false, DaysUntilColumn = "expirationDate", Aliases = ["days until expiry"], Description = "Days until the waiver expires (negative = expired)." },
                S("authorizedBy", "Authorized By", 160, false, true, "authorized", "approver"),
                S("addedBy", "Added By", 140, false, true),
                D("addedDate", "Date Added", 120, false, false, "added", "created"),
                S("remarks", "Remarks", 260, false, false, "remarks"),
                E("severity", "Major / Minor", ["Major", "Minor"], 120, false, "severity", "major", "minor"),
                S("insuranceType", "Insurance Type", 170, false, true, "insurance type", "coverage"),
                S("policyNumber", "Policy Number", 140),
                S("vendorType", "Vendor Type", 140, false, true),
                S("customerName", "Customer", 200, false, true, "customer", "client"),
                MasterBuCol(),
            ],
            Kpis =
            [
                new KpiDefinition { Key = "total", Label = "Total waived deficiencies", Icon = "verified_user", Tone = "info" },
                new KpiDefinition { Key = "active", Label = "Active waivers", Icon = "task_alt", Filters = [F("waiverStatus", "eq", "Active")], Tone = "good" },
                new KpiDefinition { Key = "expiring", Label = "Expiring ≤ 30 days", Icon = "event", Filters = [F("daysUntilExpiry", "between", "0", "30")], Tone = "warn" },
                new KpiDefinition { Key = "expired", Label = "Expired waivers", Icon = "event_busy", Filters = [F("waiverStatus", "eq", "Expired")], Tone = "bad" },
                new KpiDefinition { Key = "vendors", Label = "Vendors with waivers", Icon = "storefront", Kind = KpiKind.DistinctCount, Column = "vendorNumber" },
            ],
            Charts =
            [
                new ChartDefinition { Key = "byBu", Title = "Waived deficiencies by business unit", Type = "bar", Column = "businessUnit", Top = 12 },
                new ChartDefinition { Key = "byCategory", Title = "Waivers by category", Type = "donut", Column = "category" },
                new ChartDefinition { Key = "monthly", Title = "Monthly waiver trend", Type = "line", Kind = ChartKind.Monthly, Column = "addedDate", MetricLabel = "Waivers added" },
                new ChartDefinition { Key = "topVendors", Title = "Top vendors by waivers", Type = "hbar", Column = "vendorName", Top = 10 },
                new ChartDefinition { Key = "byStatus", Title = "Waiver status distribution", Type = "donut", Column = "waiverStatus" },
            ],
        };
        return new ReportDefinition<WaiverRow>(meta, (db, today) => db.Waivers.Select(w => new WaiverRow
        {
            Id = w.Id,
            VendorNumber = w.Deficiency!.Insured!.VendorNumber,
            VendorName = w.Deficiency.Insured.Name,
            VendorType = w.Deficiency.Insured.VendorType,
            CustomerName = w.Deficiency.Insured.Customer!.Name,
            Deficiency = w.Deficiency.DeficiencyMaster!.Name,
            Category = w.Deficiency.DeficiencyMaster.Category,
            Severity = w.Deficiency.DeficiencyMaster.Severity,
            InsuranceType = w.Deficiency.InsuranceType,
            PolicyNumber = w.Deficiency.PolicyNumber,
            EffectiveDate = w.EffectiveDate,
            ExpirationDate = w.ExpirationDate,
            WaiverStatus = w.EffectiveDate > today ? WaiverStatuses.Future : w.ExpirationDate < today ? WaiverStatuses.Expired : WaiverStatuses.Active,
            ReasonCode = w.ReasonCode,
            AuthorizedBy = w.AuthorizedBy,
            AddedBy = w.AddedBy,
            AddedDate = w.AddedDate,
            Remarks = w.Remarks,
            BusinessUnit = w.Deficiency.Insured.BusinessUnit!.Name,
            MasterBusinessUnit = w.Deficiency.Insured.BusinessUnit.MasterBusinessUnit != null ? w.Deficiency.Insured.BusinessUnit.MasterBusinessUnit.Name : w.Deficiency.Insured.BusinessUnit.Name,
        }), (row, today) => row.DaysUntilExpiry = (int)(row.ExpirationDate.Date - today.Date).TotalDays);
    }

    // ------------------------------------------------------------------ Vendor risk

    private static IReportDefinition BuildVendorRisk()
    {
        var meta = new ReportMetadata
        {
            Id = VendorRisk,
            Name = "Vendor Risk Report",
            Category = "Insurance Compliance",
            Icon = "shield",
            Description = "Risk type for each active vendor: high risk, low risk, or risk-free, with the stored risk class and outstanding deficiencies.",
            SourceRule = "Active accounts (not ARC/CRP). High risk: risk class High or Elevated, or a major deficiency that is not waived. Risk-free: risk class Low and no outstanding deficiency. Low risk: every other vendor.",
            PrimaryDateColumn = "lastReviewedDate",
            DefaultSortColumn = "outstandingDeficiencies",
            DefaultSortDescending = true,
            BusinessUnitColumn = "businessUnit",
            StatusColumn = "riskType",
            Keywords = ["vendor risk", "risk analysis", "risk type", "high risk", "low risk", "risk-free", "risk free", "risk class"],
            SampleQuestions = ["Show high risk vendors", "Show low risk vendors", "Show risk-free vendors", "Analyze vendor risk"],
            Columns =
            [
                S("vendorNumber", "Vendor Number", 130, true, false, "vendor no"),
                S("vendorName", "Vendor Name", 230, true, true, "vendor", "insured"),
                E("riskType", "Risk Type", RiskTypes.All, 130, true, "risk type", "high risk", "low risk", "risk-free", "risk free"),
                E("riskClass", "Risk Class", ReferenceData.RiskClasses, 120, true, "risk class", "class"),
                E("complianceStatus", "Compliance Status", ComplianceLabels.All, 150, true, "compliance", "status"),
                N("outstandingDeficiencies", "Outstanding Deficiencies", 160, true, "outstanding", "deficiencies"),
                N("majorDeficiencies", "Major Deficiencies", 140, false, "major"),
                BusinessUnitCol(),
                S("vendorType", "Vendor Type", 140, false, true, "vendor type", "trade"),
                S("customerName", "Customer", 200, false, true, "customer", "client"),
                D("certificateExpiration", "Certificate Expiration", 150, false, false, "expiration", "certificate"),
                new ColumnDefinition { Key = "daysToExpiration", Header = "Days to Expiration", Type = ColumnType.Number, DefaultWidth = 130, DefaultVisible = false, DaysUntilColumn = "certificateExpiration", Aliases = ["days to expiration"], Description = "Days until the earliest certificate on file expires (negative = expired)." },
                D("lastReviewedDate", "Last Reviewed", 130, false, false, "reviewed"),
                E("accountStatus", "Account Status", [AccountStatusCodes.ActiveLabel, AccountStatusCodes.DefaultLabel, AccountStatusCodes.ReferralLabel, AccountStatusCodes.PendingLabel], 130, false),
                MasterBuCol(),
                S("state", "State", 80, false, true),
            ],
            Kpis =
            [
                new KpiDefinition { Key = "total", Label = "Vendors in view", Icon = "storefront" },
                new KpiDefinition { Key = "high", Label = "High-risk vendors", Icon = "gpp_bad", Filters = [F("riskType", "eq", RiskTypes.High)], Tone = "bad", Description = "High or elevated risk class, or a major deficiency that is not waived." },
                new KpiDefinition { Key = "low", Label = "Low-risk vendors", Icon = "gpp_maybe", Filters = [F("riskType", "eq", RiskTypes.Low)], Tone = "warn" },
                new KpiDefinition { Key = "free", Label = "Risk-free vendors", Icon = "verified_user", Filters = [F("riskType", "eq", RiskTypes.Free)], Tone = "good", Description = "Low risk class and no outstanding deficiency." },
                new KpiDefinition { Key = "highPct", Label = "High-risk share", Icon = "percent", Kind = KpiKind.Percent, Filters = [F("riskType", "eq", RiskTypes.High)], Format = "percent", Tone = "bad" },
            ],
            Charts =
            [
                new ChartDefinition { Key = "byType", Title = "Vendors by risk type", Type = "donut", Column = "riskType" },
                new ChartDefinition { Key = "byClass", Title = "Stored risk class", Type = "donut", Column = "riskClass" },
                new ChartDefinition { Key = "byBu", Title = "Vendors by business unit", Type = "bar", Column = "businessUnit", Top = 12 },
                new ChartDefinition { Key = "topVendors", Title = "Vendors with the most outstanding deficiencies", Type = "hbar", Column = "vendorName", MetricColumn = "outstandingDeficiencies", MetricLabel = "Outstanding deficiencies", Top = 10 },
            ],
        };
        return new ReportDefinition<VendorRiskRow>(meta, (db, today) => db.Insureds
            .Where(i => i.StatusCode != AccountStatusCodes.Archived && i.StatusCode != AccountStatusCodes.Crp)
            .Select(i => new VendorRiskRow
            {
                Id = i.Id,
                VendorNumber = i.VendorNumber,
                VendorName = i.Name,
                VendorType = i.VendorType,
                CustomerName = i.Customer!.Name,
                BusinessUnit = i.BusinessUnit!.Name,
                MasterBusinessUnit = i.BusinessUnit.MasterBusinessUnit != null ? i.BusinessUnit.MasterBusinessUnit.Name : i.BusinessUnit.Name,
                ComplianceStatus = i.Deficiencies.Any(d => d.DeficiencyMaster!.Severity == "Major" && !d.Waivers.Any(w => w.EffectiveDate <= today && w.ExpirationDate >= today))
                    ? ComplianceLabels.NonCompliant : ComplianceLabels.Compliant,
                OutstandingDeficiencies = i.Deficiencies.Count(d => !d.Waivers.Any(w => w.EffectiveDate <= today && w.ExpirationDate >= today)),
                MajorDeficiencies = i.Deficiencies.Count(d => d.DeficiencyMaster!.Severity == "Major" && !d.Waivers.Any(w => w.EffectiveDate <= today && w.ExpirationDate >= today)),
                CertificateExpiration = i.Policies.Min(p => (DateTime?)p.ExpirationDate) ?? today,
                AccountStatus = i.StatusCode == AccountStatusCodes.Active ? AccountStatusCodes.ActiveLabel
                    : i.StatusCode == AccountStatusCodes.Default ? AccountStatusCodes.DefaultLabel
                    : i.StatusCode == AccountStatusCodes.Referral ? AccountStatusCodes.ReferralLabel : AccountStatusCodes.PendingLabel,
                LastReviewedDate = i.LastReviewedDate,
                RiskClass = i.RiskClass,
                State = i.State,
                RiskType = (i.RiskClass == "High" || i.RiskClass == "Elevated"
                        || i.Deficiencies.Any(d => d.DeficiencyMaster!.Severity == "Major" && !d.Waivers.Any(w => w.EffectiveDate <= today && w.ExpirationDate >= today)))
                    ? RiskTypes.High
                    : (i.RiskClass == "Low" && !i.Deficiencies.Any(d => !d.Waivers.Any(w => w.EffectiveDate <= today && w.ExpirationDate >= today)))
                        ? RiskTypes.Free
                        : RiskTypes.Low,
            }),
            (row, today) => row.DaysToExpiration = (int)(row.CertificateExpiration.Date - today.Date).TotalDays);
    }
}

// ---- flat row types (one per report). Property names match column keys. ----

public sealed class DefaultRow
{
    public int Id { get; set; }
    public string VendorNumber { get; set; } = "";
    public string InsuredName { get; set; } = "";
    public string City { get; set; } = "";
    public string State { get; set; } = "";
    public string Zip { get; set; } = "";
    public string VendorType { get; set; } = "";
    public string CustomerName { get; set; } = "";
    public string InsuranceType { get; set; } = "";
    public string PolicyNumber { get; set; } = "";
    public string Carrier { get; set; } = "";
    public string Deficiency { get; set; } = "";
    public string Category { get; set; } = "";
    public string Severity { get; set; } = "";
    public decimal RequiredAmount { get; set; }
    public string ActualAmount { get; set; } = "";
    public DateTime? DeficiencyExpirationDate { get; set; }
    public string Producer { get; set; } = "";
    public string ProducerState { get; set; } = "";
    public string BusinessUnit { get; set; } = "";
    public string MasterBusinessUnit { get; set; } = "";
    public DateTime DefaultDate { get; set; }
    public int DaysInDefault { get; set; }
    public string Waived { get; set; } = "";
    public string DefaultStatus { get; set; } = "";
    public int NoticeDays { get; set; }
}

public sealed class AccountRow
{
    public int Id { get; set; }
    public string VendorNumber { get; set; } = "";
    public string InsuredName { get; set; } = "";
    public string CustomerName { get; set; } = "";
    public string VendorType { get; set; } = "";
    public string StatusCode { get; set; } = "";
    public string AccountStatus { get; set; } = "";
    public DateTime? StatusDate { get; set; }
    public DateTime ActivationDate { get; set; }
    public string BusinessUnit { get; set; } = "";
    public string MasterBusinessUnit { get; set; } = "";
    public string Producer { get; set; } = "";
    public string City { get; set; } = "";
    public string State { get; set; } = "";
    public string RiskClass { get; set; } = "";
    public string ComplianceStatus { get; set; } = "";
    public int OpenDeficiencies { get; set; }
    public DateTime CoverageExpiration { get; set; }
    public int PolicyCount { get; set; }
}

public sealed class ComplianceRow
{
    public int Id { get; set; }
    public string VendorNumber { get; set; } = "";
    public string VendorName { get; set; } = "";
    public string VendorType { get; set; } = "";
    public string CustomerName { get; set; } = "";
    public string BusinessUnit { get; set; } = "";
    public string MasterBusinessUnit { get; set; } = "";
    public string ComplianceStatus { get; set; } = "";
    public int OutstandingDeficiencies { get; set; }
    public int MajorDeficiencies { get; set; }
    public int WaivedDeficiencies { get; set; }
    public string DeficiencyCategories { get; set; } = "";
    public DateTime CertificateExpiration { get; set; }
    public int DaysToExpiration { get; set; }
    public string AccountStatus { get; set; } = "";
    public DateTime LastReviewedDate { get; set; }
    public string RiskClass { get; set; } = "";
    public string State { get; set; } = "";
}

public sealed class VendorRiskRow
{
    public int Id { get; set; }
    public string VendorNumber { get; set; } = "";
    public string VendorName { get; set; } = "";
    public string VendorType { get; set; } = "";
    public string CustomerName { get; set; } = "";
    public string BusinessUnit { get; set; } = "";
    public string MasterBusinessUnit { get; set; } = "";
    public string RiskType { get; set; } = "";
    public string RiskClass { get; set; } = "";
    public string ComplianceStatus { get; set; } = "";
    public int OutstandingDeficiencies { get; set; }
    public int MajorDeficiencies { get; set; }
    public DateTime CertificateExpiration { get; set; }
    public int DaysToExpiration { get; set; }
    public string AccountStatus { get; set; } = "";
    public DateTime LastReviewedDate { get; set; }
    public string State { get; set; } = "";
}

public sealed class WaiverRow
{
    public int Id { get; set; }
    public string VendorNumber { get; set; } = "";
    public string VendorName { get; set; } = "";
    public string VendorType { get; set; } = "";
    public string CustomerName { get; set; } = "";
    public string Deficiency { get; set; } = "";
    public string Category { get; set; } = "";
    public string Severity { get; set; } = "";
    public string InsuranceType { get; set; } = "";
    public string PolicyNumber { get; set; } = "";
    public DateTime EffectiveDate { get; set; }
    public DateTime ExpirationDate { get; set; }
    public string WaiverStatus { get; set; } = "";
    public int DaysUntilExpiry { get; set; }
    public string ReasonCode { get; set; } = "";
    public string AuthorizedBy { get; set; } = "";
    public string AddedBy { get; set; } = "";
    public DateTime AddedDate { get; set; }
    public string Remarks { get; set; } = "";
    public string BusinessUnit { get; set; } = "";
    public string MasterBusinessUnit { get; set; } = "";
}
