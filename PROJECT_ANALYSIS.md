# Project Analysis — AI-Powered Reporting Dashboard

_Analysis date: 2026-11-30_

## 1. Existing folder (before this work)

Working directory: `G:\Reetesh Jain\2026\ODSPro Migration\EmailNotification_prabhat\adminwebsite` (git repository, branch `Web_Migration_ODSPRO`).

> **Location:** the dashboard was built in `adminwebsite\ReportingDashboard` and has since moved to `G:\Hackthon\Reetesh Jain\ReportingDashboard`. The legacy-code findings below still refer to the `adminwebsite` repository.

| Item | What it is |
|---|---|
| `EBIX.sln` | Visual Studio solution for the legacy ODS Pro admin site |
| `EBIXWebSite/` | ASP.NET **Web Forms** website (.NET Framework **4.0**): 81 `.aspx` pages, 16 `.ascx` user controls, `ODS_Pro/` screens (Business Unit, Deficiency, Notices cycle, Audit letters, Endorsements, Client parameters…) |
| `BusinessLogic/` | .NET Framework 4.0 class library (≈150 `.cs` files): BusinessObjectModel, Controller, DataAccessLayer, SSO/OneLogin |
| `CustomPasswordTextBox/` | Custom Web Forms control project |
| `DatabaseScripts/` | SQL Server database project (`.dbproj`, ≈116 `.sql` scripts) |
| `PrecompiledWeb/`, `packages/`, `Tools/`, `*.7z`, `WindowsBase.dll` | Build output, NuGet packages, tooling, archives |
| `README.md` | Empty (0 bytes) |
| `IMPLEMENTATION_DELIVERABLES.txt`, `SetupLocalIIS.cmd` | Notes and IIS setup script for the legacy site |

**No Angular or .NET Core application existed.** The legacy app uses an unrelated stack (Web Forms, .NET Framework 4.0) with many uncommitted changes on the current branch, so it was left untouched.

The new app has its own schema and demo data and does not connect to the legacy database.

### Legacy report definitions used (no CLAUDE.md exists in the folder)

| Source | Finding used in the new reports |
|---|---|
| `EBIXWebSite/App_Code/CS/ReportData.cs` | Standard SSRS reports: `ActiveAccountStatus`, `InsuranceDefault`, `Referral`, `Cancellation`, `UnmatchCertificate` |
| `DatabaseScripts/.../spSQLRptDefaultSuppressDef.sql` | **Insurance Default Report**: `InsPolicyMaster` with `InactSusWho = 'ACC'` and today ≥ `InActSusDate` + `NOTICEPARAM.NCNSDays` (vendor type, else `All`), joined to `InsDeficiency`, `DeficiencyMaster`, `tblMajorMinor`, `ProducerMaster`, `tblBus1–4`; a waiver is shown when today is between `dtmWaiverEffDate` and `dtmWaiverExpires` |
| `DatabaseScripts/.../USP_DASHBOARD.sql` | Status codes: Active = `InactSusWho` not in (`ARC`,`CRP`) or null; Inactive = `ARC`/`CRP`; Referral = `R%`; Default = `ACC` |
| `USP_GetOutOfCompliance.sql` | Compliance flag history in `tblInsuredStatusHistory` (`DATE`, `COMPLIANCE`) and vendors with major deficiencies (`vwVendorsWMajorDefs`) |
| `USP_Insert_DeficienciesWaivers.sql`, `BusinessObjectModel/Deficiencies.cs` | Waiver fields: deficiency, vendor, effective / expiry dates, reason code, authorised by, added by, remarks |

Values the legacy system configures per client (notice days, waiver reason codes) are illustrative demo values.

## 2. Installed tooling (detected)

| Tool | Version |
|---|---|
| .NET SDKs | 6.0.428, **9.0.321** (used) |
| Node.js / npm | **24.22.2** / 12.0.2 |
| Angular CLI | **21.2.31** (v21 LTS line; installed per-project via npx) |
| SQL Server | **LocalDB `MSSQLLocalDB`** (used by default), plus SQL Server / SQLEXPRESS services |
| Python | not installed (not needed) |
| Windows PowerShell | blocked by group policy on this machine; Git Bash used for commands |

## 3. Decision: where the new project lives

To avoid touching the legacy solution, everything new is in a self-contained sub-folder:

```
adminwebsite/
├── (legacy files — unchanged)
└── ReportingDashboard/          ← new
    ├── frontend/                Angular 21 + Angular Material 21 + Chart.js
    ├── backend/                 ASP.NET Core 9 Web API (Clean Architecture)
    │   ├── ReportingDashboard.API/
    │   ├── ReportingDashboard.Application/
    │   ├── ReportingDashboard.Domain/
    │   ├── ReportingDashboard.Infrastructure/
    │   └── ReportingDashboard.Tests/
    ├── database/                SQL scripts generated from EF Core migrations
    ├── documentation/           architecture, API, AI, testing docs
    ├── PROJECT_ANALYSIS.md
    └── README.md
```

## 4. Proposed (and implemented) architecture

```
Angular SPA  ──HTTP/JSON──▶  ASP.NET Core API  ──▶  Application services  ──▶  EF Core  ──▶  SQL Server
 (no secrets)                 controllers,          report engine,             AppDbContext    (LocalDB)
                              validation,           query validator,
                              rate limiting         AI orchestration ──▶ IAiProvider ─┬─ ClaudeAiProvider (Anthropic SDK)
                                                                                     └─ DemoAiProvider (deterministic)
```

* **Domain** – entities shaped like the legacy tables (BusinessUnit, Customer, Producer, Carrier, Insured, Policy, DeficiencyMaster, Deficiency, DeficiencyWaiver, InsuredStatusHistory, NoticeParam) plus users, preferences, saved reports, report runs.
* **Application** – catalog of the four reports (Insurance Default, Active Account, Compliance, Waived Deficiency) with KPIs and charts, a **safe query engine** that compiles a structured `ReportQuery` into LINQ expression trees (parameterised SQL, never raw SQL), validation, analytics, AI analysis, AI orchestration, exports orchestration, dashboard.
* **Infrastructure** – EF Core (SQL Server or InMemory), migrations, deterministic seeder, export writers (ClosedXML, PDFsharp/MigraDoc, CSV, JSON, HTML), Claude provider.
* **API** – REST controllers, standard `ApiResponse<T>` envelope, global exception handler, Swagger, CORS, rate limiting, health check, cookie-based authentication with hashed passwords (see documentation/ARCHITECTURE.md → Authentication).
* **Frontend** – standalone components + signals; `core/` (API client, models, theme, preferences), `shared/` (report grid, column manager, insights panel, charts, KPI cards), feature folders per page.

## 5. Database schema (summary)

`BusinessUnits` (self-referencing master/child) · `Customers` · `Producers` · `Carriers` · `Insureds` · `Policies` · `DeficiencyMasters` · `Deficiencies` · `Waivers` · `StatusHistory` · `NoticeParams` · `Users` · `ColumnPreferences` · `SavedReports` · `ReportRuns`.
All FKs are `RESTRICT`; indexes on status/date columns used by filters. See `documentation/ARCHITECTURE.md`.

## 6. How to run (short)

```powershell
cd ReportingDashboard\backend
dotnet run --project ReportingDashboard.API --launch-profile http      # http://localhost:5180/swagger
cd ..\frontend
npm install
npm start                                                             # http://localhost:4200
```

Full instructions, configuration and test commands are in `README.md`.
