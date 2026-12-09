namespace ReportingDashboard.Domain.Entities;

// Domain modelled on the legacy ODS Pro schema (InsPolicyMaster, InsDeficiency, DeficiencyMaster,
// InsDeficienciesWaivers, tblInsuredStatusHistory, NoticeParam, tblBus1..4) so report rules match the
// existing SSRS reports (e.g. spSQLRptDefaultSuppressDef, USP_DASHBOARD).

/// <summary>Business unit hierarchy (legacy tblBus1/tblBus2). Master units have no parent.</summary>
public class BusinessUnit
{
    public int Id { get; set; }
    public string Code { get; set; } = "";
    public string Name { get; set; } = "";
    public int? MasterBusinessUnitId { get; set; }
    public BusinessUnit? MasterBusinessUnit { get; set; }
    public List<BusinessUnit> Children { get; set; } = [];
}

/// <summary>Client / customer that requires its vendors to carry insurance.</summary>
public class Customer
{
    public int Id { get; set; }
    public string CustomerNumber { get; set; } = "";
    public string Name { get; set; } = "";
    public string Industry { get; set; } = "";
    public string State { get; set; } = "";
    public int BusinessUnitId { get; set; }
    public BusinessUnit? BusinessUnit { get; set; }
}

/// <summary>Insurance producer / agent (legacy ProducerMaster).</summary>
public class Producer
{
    public int Id { get; set; }
    public string ProducerCode { get; set; } = "";
    public string Name { get; set; } = "";
    public string City { get; set; } = "";
    public string State { get; set; } = "";
}

public class Carrier
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string AmBestRating { get; set; } = "";
}

/// <summary>Insured vendor account (legacy InsPolicyMaster). StatusCode mirrors InactSusWho.</summary>
public class Insured
{
    public int Id { get; set; }
    public string VendorNumber { get; set; } = "";
    public string Name { get; set; } = "";
    public string Address1 { get; set; } = "";
    public string City { get; set; } = "";
    public string State { get; set; } = "";
    public string Zip { get; set; } = "";
    public string VendorType { get; set; } = "";
    /// <summary>Legacy InactSusWho: "" active, ACC default, RFR referral, PND pending, ARC/CRP inactive.</summary>
    public string StatusCode { get; set; } = "";
    /// <summary>Legacy InActSusDate: when the current status was set.</summary>
    public DateTime? StatusDate { get; set; }
    public DateTime ActivationDate { get; set; }
    public string RiskClass { get; set; } = "";
    public DateTime LastReviewedDate { get; set; }
    public int CustomerId { get; set; }
    public Customer? Customer { get; set; }
    public int BusinessUnitId { get; set; }
    public BusinessUnit? BusinessUnit { get; set; }
    public int ProducerId { get; set; }
    public Producer? Producer { get; set; }
    public List<Policy> Policies { get; set; } = [];
    public List<Deficiency> Deficiencies { get; set; } = [];
}

/// <summary>Coverage on file for an insured (certificate of insurance line).</summary>
public class Policy
{
    public int Id { get; set; }
    public int InsuredId { get; set; }
    public Insured? Insured { get; set; }
    public string InsuranceType { get; set; } = "";
    public string PolicyNumber { get; set; } = "";
    public int CarrierId { get; set; }
    public Carrier? Carrier { get; set; }
    public DateTime EffectiveDate { get; set; }
    public DateTime ExpirationDate { get; set; }
    public decimal LimitAmount { get; set; }
}

/// <summary>Deficiency catalogue (legacy DeficiencyMaster + tblMajorMinor).</summary>
public class DeficiencyMaster
{
    public int Id { get; set; }
    public string Code { get; set; } = "";
    public string Name { get; set; } = "";
    public string Category { get; set; } = "";
    /// <summary>Major | Minor</summary>
    public string Severity { get; set; } = "Minor";
}

/// <summary>An outstanding deficiency on an insured's coverage (legacy InsDeficiency).</summary>
public class Deficiency
{
    public int Id { get; set; }
    public int InsuredId { get; set; }
    public Insured? Insured { get; set; }
    public int DeficiencyMasterId { get; set; }
    public DeficiencyMaster? DeficiencyMaster { get; set; }
    public string InsuranceType { get; set; } = "";
    public string PolicyNumber { get; set; } = "";
    public decimal? RequiredAmount { get; set; }
    public string ActualText { get; set; } = "";
    public DateTime? ExpirationDate { get; set; }
    public int? ProducerId { get; set; }
    public Producer? Producer { get; set; }
    public DateTime CreatedDate { get; set; }
    public List<DeficiencyWaiver> Waivers { get; set; } = [];
}

/// <summary>Waiver of a deficiency (legacy InsDeficienciesWaivers).</summary>
public class DeficiencyWaiver
{
    public int Id { get; set; }
    public int DeficiencyId { get; set; }
    public Deficiency? Deficiency { get; set; }
    public int InsuredId { get; set; }
    public DateTime EffectiveDate { get; set; }
    public DateTime ExpirationDate { get; set; }
    public string ReasonCode { get; set; } = "";
    public string AuthorizedBy { get; set; } = "";
    public string AddedBy { get; set; } = "";
    public DateTime AddedDate { get; set; }
    public string Remarks { get; set; } = "";
}

/// <summary>Monthly compliance snapshot (legacy tblInsuredStatusHistory: DATE, COMPLIANCE, STATUS).</summary>
public class InsuredStatusHistory
{
    public long Id { get; set; }
    public int InsuredId { get; set; }
    public Insured? Insured { get; set; }
    public DateTime Date { get; set; }
    public bool IsCompliant { get; set; }
    public string StatusCode { get; set; } = "";
    public int BusinessUnitId { get; set; }
}

/// <summary>Non-compliance notice period by vendor type (legacy NOTICEPARAM.NCNSDays; "All" is the fallback).</summary>
public class NoticeParam
{
    public int Id { get; set; }
    public string VendorType { get; set; } = "All";
    public int NcnsDays { get; set; }
}

/// <summary>Application user. Passwords are stored only as salted PBKDF2 hashes (ASP.NET Core Identity PasswordHasher).</summary>
public class AppUser
{
    public int Id { get; set; }
    public string UserName { get; set; } = "";
    public string DisplayName { get; set; } = "";
    public string Email { get; set; } = "";
    public string Role { get; set; } = "Analyst";
    /// <summary>Null = no password set (account cannot sign in).</summary>
    public string? PasswordHash { get; set; }
    public bool IsActive { get; set; } = true;
    public int FailedLoginCount { get; set; }
    public DateTime? LockoutEndUtc { get; set; }
    public DateTime? LastLoginUtc { get; set; }
}

/// <summary>Per-user column layout for a report (JSON payload).</summary>
public class UserColumnPreference
{
    public int Id { get; set; }
    public string UserName { get; set; } = "";
    public string ReportId { get; set; } = "";
    public string LayoutJson { get; set; } = "[]";
    public DateTime UpdatedAt { get; set; }
}

/// <summary>A named, re-runnable report configuration (query + layout).</summary>
public class SavedReport
{
    public int Id { get; set; }
    public string UserName { get; set; } = "";
    public string Name { get; set; } = "";
    public string Description { get; set; } = "";
    public string ReportId { get; set; } = "";
    public string QueryJson { get; set; } = "{}";
    public string? LayoutJson { get; set; }
    public bool IsFavorite { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? LastRunAt { get; set; }
}

/// <summary>Audit/history row written when a report is run, exported or queried by AI.</summary>
public class ReportRun
{
    public long Id { get; set; }
    public string UserName { get; set; } = "";
    public string ReportId { get; set; } = "";
    /// <summary>grid | ai | voice | export | saved</summary>
    public string Source { get; set; } = RunSources.Grid;
    public string? ExportFormat { get; set; }
    public string? NaturalLanguageQuery { get; set; }
    public string QueryJson { get; set; } = "{}";
    public int RecordCount { get; set; }
    public int DurationMs { get; set; }
    public DateTime RunAt { get; set; }
}

/// <summary>Legacy InactSusWho codes and their display labels.</summary>
public static class AccountStatusCodes
{
    public const string Active = "", Default = "ACC", Referral = "RFR", Pending = "PND", Archived = "ARC", Crp = "CRP";
    public static readonly string[] Inactive = [Archived, Crp];
    public const string ActiveLabel = "Active", DefaultLabel = "Default", ReferralLabel = "Referral", PendingLabel = "Pending", InactiveLabel = "Inactive";
    public static readonly string[] Labels = [ActiveLabel, DefaultLabel, ReferralLabel, PendingLabel, InactiveLabel];
}

public static class ComplianceLabels
{
    public const string Compliant = "Compliant", NonCompliant = "Non-Compliant";
    public static readonly string[] All = [Compliant, NonCompliant];
}

public static class WaiverStatuses
{
    public const string Active = "Active", Expired = "Expired", Future = "Future";
    public static readonly string[] All = [Active, Expired, Future];
}

/// <summary>
/// Computed vendor risk type. High wins over the others: an elevated or high risk class, or a major deficiency that is not waived.
/// Risk-free is a low risk class with nothing outstanding. Every other vendor is low risk.
/// </summary>
public static class RiskTypes
{
    public const string High = "High", Low = "Low", Free = "Risk-free";
    public static readonly string[] All = [High, Low, Free];
}

public static class RunSources
{
    public const string Grid = "grid", Ai = "ai", Voice = "voice", Export = "export", Saved = "saved";
}

public static class ReferenceData
{
    public static readonly string[] InsuranceTypes =
        ["General Liability", "Automobile Liability", "Workers Compensation", "Umbrella / Excess", "Professional Liability", "Property", "Pollution Liability"];

    public static readonly string[] VendorTypes =
        ["Subcontractor", "Supplier", "Property Manager", "Consultant", "Tenant", "Transportation"];

    public static readonly string[] DeficiencyCategories =
        ["Coverage Limits", "Endorsements", "Missing Coverage", "Expired Coverage", "Documentation", "Carrier Rating"];

    /// <summary>Demo waiver reason codes (legacy WaiverReasonCode is client-configured; these are illustrative).</summary>
    public static readonly string[] WaiverReasonCodes = ["RISK-ACC", "CONTRACT", "TEMP-EXT", "SELF-INS", "OWNER-OK"];

    public static readonly string[] RiskClasses = ["Low", "Moderate", "Elevated", "High"];
}
