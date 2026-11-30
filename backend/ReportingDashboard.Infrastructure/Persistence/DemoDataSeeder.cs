using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using ReportingDashboard.Application.Ai;
using ReportingDashboard.Application.Common;
using ReportingDashboard.Application.Reports;
using ReportingDashboard.Domain.Entities;

namespace ReportingDashboard.Infrastructure.Persistence;

/// <summary>
/// Deterministic DEMO data shaped like the legacy ODS Pro tables. A fixed random seed produces identical records on every
/// machine; dates are offsets from the seeding day so "expiring within 30 days" and "this month" always have data.
/// Reset re-creates the database and re-anchors dates to today. Names and figures are fictitious.
/// </summary>
public class DemoDataSeeder(AppDbContext db, IClock clock, ILookupCache lookups, ILogger<DemoDataSeeder> logger, int insuredCount = DemoDataSeeder.DefaultInsuredCount) : IDemoDataSeeder
{
    public const int Seed = 20261130;
    public const string DemoUser = "demo.user";
    /// <summary>Number of insured accounts generated (configurable via DemoData:InsuredCount; max 432).</summary>
    public const int DefaultInsuredCount = 432;

    public async Task SeedAsync(bool reset, CancellationToken ct = default)
    {
        if (reset) await ClearAsync(ct);
        else if (await db.Insureds.AnyAsync(ct)) return;

        var today = clock.Today;
        var rnd = new Random(Seed);
        logger.LogInformation("Seeding deterministic demo data anchored at {Today:yyyy-MM-dd}", today);

        db.Users.AddRange(
            new AppUser { UserName = DemoUser, DisplayName = "Demo Analyst", Email = "demo.analyst@example.com", Role = "Analyst" },
            new AppUser { UserName = "demo.manager", DisplayName = "Demo Manager", Email = "demo.manager@example.com", Role = "Manager" },
            new AppUser { UserName = "demo.admin", DisplayName = "Demo Administrator", Email = "demo.admin@example.com", Role = "Administrator" });

        // ---------- business units (Bus1 = master region, Bus2 = unit) ----------
        var structure = new (string Code, string Name, (string Code, string Name)[] Children)[]
        {
            ("NE", "Northeast Region", [("NE-CON", "Construction Services"), ("NE-HLT", "Healthcare Facilities"), ("NE-PUB", "Public Works")]),
            ("SE", "Southeast Region", [("SE-TRN", "Transportation & Logistics"), ("SE-HOS", "Hospitality Properties"), ("SE-RES", "Residential Development")]),
            ("CE", "Central Region", [("CE-MFG", "Manufacturing Plants"), ("CE-ENR", "Energy & Utilities"), ("CE-RTL", "Retail Centers")]),
            ("WE", "West Region", [("WE-TEC", "Technology Campuses"), ("WE-COM", "Commercial Real Estate"), ("WE-INF", "Infrastructure Projects")]),
        };
        var units = new List<BusinessUnit>();
        foreach (var (code, name, children) in structure)
        {
            var master = new BusinessUnit { Code = code, Name = name };
            db.BusinessUnits.Add(master);
            foreach (var (cc, cn) in children)
            {
                var child = new BusinessUnit { Code = cc, Name = cn, MasterBusinessUnit = master };
                db.BusinessUnits.Add(child);
                units.Add(child);
            }
        }

        // ---------- notice parameters (legacy NOTICEPARAM.NCNSDays) ----------
        db.NoticeParams.AddRange(
            new NoticeParam { VendorType = "All", NcnsDays = 15 },
            new NoticeParam { VendorType = "Subcontractor", NcnsDays = 10 },
            new NoticeParam { VendorType = "Supplier", NcnsDays = 30 },
            new NoticeParam { VendorType = "Tenant", NcnsDays = 30 },
            new NoticeParam { VendorType = "Property Manager", NcnsDays = 20 });

        // ---------- carriers & producers ----------
        var carriers = new (string, string)[]
        {
            ("Hartwell Insurance", "A+"), ("Summit Mutual", "A"), ("Pinnacle Casualty", "A"), ("Bluewater Assurance", "A-"), ("Granite State Insurance", "A+"),
            ("Redwood Indemnity", "A-"), ("Liberty Ridge Insurance", "A"), ("Northstar Specialty", "A"), ("Evergreen Fire & Marine", "A-"), ("Atlas General", "B++"),
            ("Keystone Underwriters", "A"), ("Meridian Surety", "A+"),
        }.Select(c => new Carrier { Name = c.Item1, AmBestRating = c.Item2 }).ToList();
        db.Carriers.AddRange(carriers);
        var carrierWeights = new[] { 18, 15, 13, 11, 9, 8, 7, 6, 5, 4, 3, 2 };

        string[] cities = ["Boston", "Hartford", "Albany", "Atlanta", "Charlotte", "Miami", "Chicago", "Columbus", "Dallas", "Denver", "Phoenix", "Seattle", "San Diego", "Portland", "Nashville", "Kansas City"];
        string[] states = ["MA", "CT", "NY", "GA", "NC", "FL", "IL", "OH", "TX", "CO", "AZ", "WA", "CA", "OR", "TN", "MO"];
        string[] producerNames = ["Brightway Insurance Agency", "Coastal Risk Partners", "Summit Brokerage Group", "Harbor Point Insurance", "Keystone Risk Advisors", "Lakeshore Insurance Services",
            "Meridian Agency", "Northern Lights Brokers", "Oakwood Insurance Group", "Pioneer Risk Management", "Riverbend Agency", "Sterling Insurance Partners", "Trident Brokers", "Union Square Agency", "Westgate Insurance"];
        var producers = producerNames.Select((n, i) => { var c = rnd.Next(cities.Length); return new Producer { ProducerCode = $"PRD-{501 + i}", Name = n, City = cities[c], State = states[c] }; }).ToList();
        db.Producers.AddRange(producers);

        // ---------- deficiency catalogue (DeficiencyMaster + major/minor) ----------
        var masters = new (string Code, string Name, string Category, string Severity, string Type, decimal? Required)[]
        {
            ("GL-LIM", "General liability limit below requirement", "Coverage Limits", "Major", "General Liability", 1_000_000),
            ("AU-LIM", "Auto liability limit below requirement", "Coverage Limits", "Major", "Automobile Liability", 1_000_000),
            ("UM-LIM", "Umbrella / excess limit below requirement", "Coverage Limits", "Minor", "Umbrella / Excess", 5_000_000),
            ("WC-EL", "Employer's liability limit below requirement", "Coverage Limits", "Minor", "Workers Compensation", 500_000),
            ("AI-END", "Additional insured endorsement missing", "Endorsements", "Major", "General Liability", null),
            ("WOS-END", "Waiver of subrogation not provided", "Endorsements", "Minor", "General Liability", null),
            ("PNC-END", "Primary & non-contributory wording missing", "Endorsements", "Minor", "General Liability", null),
            ("WC-MIS", "Workers compensation coverage not evidenced", "Missing Coverage", "Major", "Workers Compensation", null),
            ("PL-MIS", "Professional liability not evidenced", "Missing Coverage", "Major", "Professional Liability", 1_000_000),
            ("POL-MIS", "Pollution liability not evidenced", "Missing Coverage", "Minor", "Pollution Liability", 1_000_000),
            ("EXP-POL", "Policy on certificate has expired", "Expired Coverage", "Major", "General Liability", null),
            ("EXP-AUTO", "Auto policy expired", "Expired Coverage", "Major", "Automobile Liability", null),
            ("DOC-HLD", "Certificate holder name incorrect", "Documentation", "Minor", "General Liability", null),
            ("DOC-PRJ", "Project / job name missing from certificate", "Documentation", "Minor", "General Liability", null),
            ("CR-RAT", "Carrier rating below A- requirement", "Carrier Rating", "Minor", "General Liability", null),
        };
        var masterEntities = masters.Select(m => new DeficiencyMaster { Code = m.Code, Name = m.Name, Category = m.Category, Severity = m.Severity }).ToList();
        db.DeficiencyMasters.AddRange(masterEntities);

        // ---------- customers ----------
        string[] customerNames = ["Apex Development Corp", "Beacon Health System", "Cobalt Logistics Group", "Delta Property Holdings", "Eagle Manufacturing Co", "Frontier Energy Partners",
            "Golden Gate Retail Trust", "Harborview Hospitality", "Ironwood Builders Inc", "Juniper Technology Campus", "Lakeside Municipal Authority", "Monarch Real Estate Fund",
            "Northgate Transit Authority", "Oakridge Medical Centers", "Pioneer Infrastructure LLC", "Quantum Data Centers", "Riverside Housing Group", "Sterling Office Parks",
            "Titan Utilities Co", "Union Station Partners", "Vanguard Distribution", "Westfield Shopping Group", "Zenith Hotels & Resorts", "Crescent Healthcare REIT",
            "Silverline Rail Corp", "Bridgeport Port Authority", "Cedarview Residential", "Bayshore Commercial", "Highland School District", "Redstone Industrial Park"];
        var customers = customerNames.Select((n, i) => new Customer
        {
            CustomerNumber = $"CLT-{1001 + i}", Name = n, Industry = n.Contains("Health") || n.Contains("Medical") ? "Healthcare" : n.Contains("Energy") || n.Contains("Utilities") ? "Energy" : "Real Estate & Construction",
            State = states[i % states.Length], BusinessUnit = units[i % units.Count],
        }).ToList();
        db.Customers.AddRange(customers);
        await db.SaveChangesAsync(ct);

        // ---------- insureds (InsPolicyMaster) ----------
        string[] surnames = ["Anderson", "Brightline", "Calloway", "Donovan", "Ellison", "Fairway", "Gallagher", "Hollis", "Ingram", "Jameson", "Kowalski", "Lombardi", "McAllister", "Nash",
            "O'Connell", "Prescott", "Quinlan", "Ramirez", "Sullivan", "Thornton", "Underwood", "Valencia", "Whitfield", "Yardley"];
        var trades = new (string Trade, string VendorType)[]
        {
            ("Electrical", "Subcontractor"), ("Plumbing", "Subcontractor"), ("HVAC", "Subcontractor"), ("Roofing", "Subcontractor"), ("Concrete", "Subcontractor"),
            ("Excavation", "Subcontractor"), ("Steel Erection", "Subcontractor"), ("Painting", "Subcontractor"), ("Fire Protection", "Subcontractor"),
            ("Building Supply", "Supplier"), ("Lumber", "Supplier"), ("Equipment Rental", "Supplier"), ("Property Management", "Property Manager"),
            ("Engineering", "Consultant"), ("Architecture", "Consultant"), ("Retail Tenant", "Tenant"), ("Freight", "Transportation"), ("Courier", "Transportation"),
        };
        string[] suffix = ["LLC", "Inc.", "Co.", "Group", "Services"];
        var combos = (from s in surnames from t in trades select (s, t)).OrderBy(_ => rnd.Next()).Take(Math.Clamp(insuredCount, 20, DefaultInsuredCount)).ToList();
        var insureds = new List<Insured>();
        for (var i = 0; i < combos.Count; i++)
        {
            var (surname, (trade, vendorType)) = combos[i];
            var roll = rnd.NextDouble();
            var status = roll < 0.60 ? AccountStatusCodes.Active : roll < 0.73 ? AccountStatusCodes.Default : roll < 0.79 ? AccountStatusCodes.Referral
                : roll < 0.86 ? AccountStatusCodes.Pending : roll < 0.94 ? AccountStatusCodes.Archived : AccountStatusCodes.Crp;
            DateTime? statusDate = status switch
            {
                AccountStatusCodes.Active => null,
                AccountStatusCodes.Default => today.AddDays(-(12 + WeightedRecent(rnd, 300))),
                AccountStatusCodes.Referral or AccountStatusCodes.Pending => today.AddDays(-rnd.Next(1, 90)),
                _ => today.AddDays(-rnd.Next(30, 700)),
            };
            var customer = customers[rnd.Next(customers.Count)];
            var unit = rnd.NextDouble() < 0.75 ? customer.BusinessUnit! : units[rnd.Next(units.Count)];
            var c = rnd.Next(cities.Length);
            var activation = today.AddDays(-WeightedRecent(rnd, 1460));
            if (statusDate is { } sd && sd < activation) activation = sd.AddDays(-rnd.Next(30, 400));
            insureds.Add(new Insured
            {
                VendorNumber = $"V{100001 + i}",
                Name = $"{surname} {trade} {suffix[rnd.Next(suffix.Length)]}",
                Address1 = $"{100 + rnd.Next(9800)} {(rnd.NextDouble() < 0.5 ? "Industrial" : "Commerce")} {(rnd.NextDouble() < 0.5 ? "Way" : "Blvd")}",
                City = cities[c], State = states[c], Zip = $"{10000 + rnd.Next(89999)}",
                VendorType = vendorType, StatusCode = status, StatusDate = statusDate, ActivationDate = activation,
                RiskClass = ReferenceData.RiskClasses[WeightedIndex(rnd, [35, 35, 20, 10])],
                LastReviewedDate = today.AddDays(-rnd.Next(0, 80)),
                Customer = customer, BusinessUnit = unit, Producer = producers[rnd.Next(producers.Count)],
            });
        }
        db.Insureds.AddRange(insureds);
        await db.SaveChangesAsync(ct);

        // ---------- coverages on file ----------
        var policies = new List<Policy>();
        var seq = 300001;
        foreach (var ins in insureds)
        {
            var types = ReferenceData.InsuranceTypes.Take(4).OrderBy(_ => rnd.Next()).Take(2 + rnd.Next(3)).ToList();
            if (ins.VendorType == "Consultant") types.Add("Professional Liability");
            foreach (var type in types.Distinct())
            {
                var eff = today.AddDays(-rnd.Next(0, 360));
                var exp = eff.AddYears(1);
                if (rnd.NextDouble() < 0.08) exp = today.AddDays(-rnd.Next(1, 60));
                policies.Add(new Policy
                {
                    Insured = ins, InsuranceType = type, PolicyNumber = $"{type[..2].ToUpperInvariant()}-{seq++}",
                    Carrier = carriers[WeightedIndex(rnd, carrierWeights)], EffectiveDate = eff, ExpirationDate = exp,
                    LimitAmount = type switch { "Umbrella / Excess" => 5_000_000, "Workers Compensation" => 1_000_000, _ => rnd.NextDouble() < 0.7 ? 1_000_000 : 2_000_000 },
                });
            }
        }
        db.Policies.AddRange(policies);
        await db.SaveChangesAsync(ct);

        // ---------- deficiencies (InsDeficiency) ----------
        var deficiencies = new List<Deficiency>();
        var majorIdx = masters.Select((m, i) => (m, i)).Where(x => x.m.Severity == "Major").Select(x => x.i).ToArray();
        var minorIdx = masters.Select((m, i) => (m, i)).Where(x => x.m.Severity == "Minor").Select(x => x.i).ToArray();
        foreach (var ins in insureds)
        {
            var (count, needMajor) = ins.StatusCode switch
            {
                AccountStatusCodes.Default => (1 + rnd.Next(5), true),
                AccountStatusCodes.Referral or AccountStatusCodes.Pending => (rnd.NextDouble() < 0.6 ? 1 + rnd.Next(3) : 0, rnd.NextDouble() < 0.4),
                AccountStatusCodes.Active => (rnd.NextDouble() < 0.33 ? 1 + rnd.Next(2) : 0, rnd.NextDouble() < 0.22),
                _ => (rnd.NextDouble() < 0.25 ? 1 + rnd.Next(2) : 0, false),
            };
            if (count == 0) continue;
            var picks = Enumerable.Range(0, masters.Length).OrderBy(_ => rnd.Next()).Take(count).ToList();
            if (needMajor && !picks.Any(p => masters[p].Severity == "Major")) picks[0] = majorIdx[rnd.Next(majorIdx.Length)];
            if (!needMajor) picks = picks.Select(p => masters[p].Severity == "Major" ? minorIdx[rnd.Next(minorIdx.Length)] : p).Distinct().ToList();
            foreach (var p in picks)
            {
                var m = masters[p];
                var policy = policies.FirstOrDefault(x => x.Insured == ins && x.InsuranceType == m.Type);
                deficiencies.Add(new Deficiency
                {
                    Insured = ins, DeficiencyMaster = masterEntities[p], InsuranceType = m.Type,
                    PolicyNumber = policy?.PolicyNumber ?? "Not provided",
                    RequiredAmount = m.Required,
                    ActualText = m.Required is { } req ? (m.Category == "Missing Coverage" ? "None" : (req / (rnd.NextDouble() < 0.5 ? 2 : 4)).ToString("C0")) : "",
                    ExpirationDate = m.Category == "Expired Coverage" ? today.AddDays(-rnd.Next(5, 120)) : policy?.ExpirationDate,
                    Producer = rnd.NextDouble() < 0.8 ? ins.Producer : producers[rnd.Next(producers.Count)],
                    CreatedDate = ins.StatusDate is { } sd && ins.StatusCode == AccountStatusCodes.Default ? sd.AddDays(-rnd.Next(0, 30)) : today.AddDays(-rnd.Next(0, 300)),
                });
            }
        }
        db.Deficiencies.AddRange(deficiencies);
        await db.SaveChangesAsync(ct);

        // ---------- waivers (InsDeficienciesWaivers) ----------
        string[] approvers = ["R. Whitaker (Risk Manager)", "S. Alvarez (Contracts)", "M. Chen (Legal)", "D. Okafor (Project Executive)", "L. Novak (Risk Manager)"];
        string[] addedBy = ["demo.user", "demo.manager", "compliance.team"];
        string[] remarks = ["Owner accepted current limits for project duration", "Renewal certificate requested from producer", "Contract allows self-insured retention",
            "Temporary extension pending carrier endorsement", "Low exposure scope; risk accepted", "Coverage confirmed verbally; awaiting paper"];
        var waivers = new List<DeficiencyWaiver>();
        foreach (var d in deficiencies)
        {
            if (rnd.NextDouble() >= 0.24) continue;
            var roll = rnd.NextDouble();
            DateTime eff, exp;
            if (roll < 0.06) { eff = today.AddDays(rnd.Next(1, 25)); exp = eff.AddDays(rnd.Next(60, 240)); }               // future
            else if (roll < 0.30) { exp = today.AddDays(-rnd.Next(1, 200)); eff = exp.AddDays(-rnd.Next(30, 240)); }      // expired
            else { eff = today.AddDays(-rnd.Next(1, 200)); exp = today.AddDays(rnd.Next(1, 240)); }                         // active
            waivers.Add(new DeficiencyWaiver
            {
                Deficiency = d, InsuredId = d.Insured!.Id, EffectiveDate = eff, ExpirationDate = exp,
                ReasonCode = ReferenceData.WaiverReasonCodes[rnd.Next(ReferenceData.WaiverReasonCodes.Length)],
                AuthorizedBy = approvers[rnd.Next(approvers.Length)], AddedBy = addedBy[rnd.Next(addedBy.Length)],
                AddedDate = (eff <= today ? eff : today).AddDays(-rnd.Next(0, 6)), Remarks = remarks[rnd.Next(remarks.Length)],
            });
        }
        db.Waivers.AddRange(waivers);
        await db.SaveChangesAsync(ct);

        // ---------- monthly compliance snapshots (tblInsuredStatusHistory) ----------
        bool CurrentlyCompliant(Insured ins) => !deficiencies.Any(d => d.Insured == ins && d.DeficiencyMaster!.Severity == "Major"
            && !waivers.Any(w => w.Deficiency == d && w.EffectiveDate <= today && w.ExpirationDate >= today));
        var monthStart = new DateTime(today.Year, today.Month, 1);
        var history = new List<InsuredStatusHistory>();
        foreach (var ins in insureds.Where(i => !AccountStatusCodes.Inactive.Contains(i.StatusCode)))
        {
            var current = CurrentlyCompliant(ins);
            for (var m = 11; m >= 0; m--)
            {
                var date = monthStart.AddMonths(-m);
                if (ins.ActivationDate > date.AddMonths(1)) continue;
                // Older snapshots drift a little from today's status (compliance improves over the year).
                var compliant = m == 0 ? current : rnd.NextDouble() < (current ? 0.06 + m * 0.012 : 0.25) ? !current : current;
                history.Add(new InsuredStatusHistory { InsuredId = ins.Id, Date = date, IsCompliant = compliant, StatusCode = ins.StatusCode, BusinessUnitId = ins.BusinessUnitId });
            }
        }
        db.StatusHistory.AddRange(history);
        await db.SaveChangesAsync(ct);

        // ---------- saved reports & usage history ----------
        var json = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        SavedReport Saved(string name, string description, string reportId, ReportQuery q, bool fav, int daysAgo) => new()
        {
            UserName = DemoUser, Name = name, Description = description, ReportId = reportId, QueryJson = JsonSerializer.Serialize(q, json),
            IsFavorite = fav, CreatedAt = clock.UtcNow.AddDays(-daysAgo), LastRunAt = clock.UtcNow.AddDays(-daysAgo / 3.0),
        };
        db.SavedReports.AddRange(
            Saved("Open major defaults", "Default records with major deficiencies that are not waived.", ReportCatalog.InsuranceDefault,
                new ReportQuery { Filters = [new FilterSpec { Field = "defaultStatus", Operator = "eq", Value = "Open – Major" }], Sort = [new SortSpec { Field = "daysInDefault", Direction = "desc" }] }, true, 20),
            Saved("Certificates expiring in 30 days", "Vendors whose earliest certificate expires within 30 days.", ReportCatalog.Compliance,
                new ReportQuery { Filters = [new FilterSpec { Field = "daysToExpiration", Operator = "between", Value = "0", ValueTo = "30" }], Sort = [new SortSpec { Field = "certificateExpiration", Direction = "asc" }] }, true, 14),
            Saved("Waivers expiring soon", "Active waivers that expire within 30 days.", ReportCatalog.WaivedDeficiencies,
                new ReportQuery { Filters = [new FilterSpec { Field = "daysUntilExpiry", Operator = "between", Value = "0", ValueTo = "30" }] }, false, 9),
            Saved("Northeast active accounts", "Active accounts (not ARC/CRP) in the Northeast Region.", ReportCatalog.ActiveAccounts,
                new ReportQuery { Filters = [new FilterSpec { Field = "accountStatus", Operator = "in", Values = ["Active", "Default", "Referral", "Pending"] }, new FilterSpec { Field = "masterBusinessUnit", Operator = "eq", Value = "Northeast Region" }] }, false, 6));

        var reportIds = new[] { ReportCatalog.InsuranceDefault, ReportCatalog.ActiveAccounts, ReportCatalog.Compliance, ReportCatalog.WaivedDeficiencies };
        var reportWeights = new[] { 26, 22, 34, 18 };
        var aiQuestions = new Dictionary<string, string[]>
        {
            [ReportCatalog.InsuranceDefault] = ["Find insurance defaults by business unit", "Show defaults older than 90 days"],
            [ReportCatalog.ActiveAccounts] = ["Show all active accounts", "Show accounts activated this month"],
            [ReportCatalog.Compliance] = ["Find non-compliant vendors", "Show certificates expiring within 30 days"],
            [ReportCatalog.WaivedDeficiencies] = ["Show all waived deficiencies", "Show waivers expiring within 30 days"],
        };
        string[] formats = ["xlsx", "pdf", "csv"];
        for (var i = 0; i < 140; i++)
        {
            var reportId = reportIds[WeightedIndex(rnd, reportWeights)];
            var roll = rnd.NextDouble();
            var source = roll < 0.55 ? RunSources.Grid : roll < 0.75 ? RunSources.Ai : roll < 0.83 ? RunSources.Voice : roll < 0.95 ? RunSources.Export : RunSources.Saved;
            db.ReportRuns.Add(new ReportRun
            {
                UserName = rnd.NextDouble() < 0.7 ? DemoUser : "demo.manager",
                ReportId = reportId, Source = source,
                ExportFormat = source == RunSources.Export ? formats[rnd.Next(formats.Length)] : null,
                NaturalLanguageQuery = source is RunSources.Ai or RunSources.Voice ? aiQuestions[reportId][rnd.Next(aiQuestions[reportId].Length)] : null,
                QueryJson = "{\"filters\":[],\"sort\":[],\"pageSize\":25}",
                RecordCount = 10 + rnd.Next(300), DurationMs = 15 + rnd.Next(250),
                RunAt = clock.UtcNow.AddMinutes(-rnd.Next(5, 30 * 24 * 60)),
            });
        }
        await db.SaveChangesAsync(ct);
        lookups.Invalidate();
        logger.LogInformation("Demo data ready: {Insureds} insureds, {Policies} coverages, {Deficiencies} deficiencies, {Waivers} waivers, {History} compliance snapshots",
            insureds.Count, policies.Count, deficiencies.Count, waivers.Count, history.Count);
    }

    /// <summary>Drops and recreates the database so the reseeded data (including identity values) is reproducible.</summary>
    private async Task ClearAsync(CancellationToken ct)
    {
        lookups.Invalidate();
        db.ChangeTracker.Clear();
        if (!db.Database.IsRelational())
        {
            await db.Database.EnsureDeletedAsync(ct);
            await db.Database.EnsureCreatedAsync(ct);
            return;
        }
        Microsoft.Data.SqlClient.SqlConnection.ClearAllPools();
        await db.Database.EnsureDeletedAsync(ct);
        await db.Database.MigrateAsync(ct);
    }

    /// <summary>Days-ago value biased towards recent dates.</summary>
    private static int WeightedRecent(Random rnd, int maxDays) => (int)(Math.Pow(rnd.NextDouble(), 1.6) * maxDays);

    private static int WeightedIndex(Random rnd, int[] weights)
    {
        var total = weights.Sum();
        var pick = rnd.Next(total);
        for (var i = 0; i < weights.Length; i++)
        {
            if (pick < weights[i]) return i;
            pick -= weights[i];
        }
        return weights.Length - 1;
    }
}
