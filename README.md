# Insight Reports — AI-Powered Insurance Reporting Dashboard

Angular 21 + ASP.NET Core 9 + SQL Server. Four insurance reports modelled on the legacy ODS Pro SSRS reports, each with an
**Overview** (KPIs + interactive charts), **Report Data** (server-side grid with dynamic columns) and **AI Analysis**, plus an AI
assistant (Claude or deterministic demo mode), voice search, and Excel / PDF / CSV / Print downloads of data and analytics.

> **Demo data.** All records are deterministic sample data shaped like the ODS Pro tables. Nothing connects to a production database.

## Reports

| Report | Selection rule (from the legacy system) |
|---|---|
| **Insurance Default** | Accounts with status `ACC` where today ≥ status date + notice days (`NOTICEPARAM.NCNSDays` for the vendor type, else `All`); one row per outstanding deficiency. "Waived" when today is within a waiver's dates (`spSQLRptDefaultSuppressDef`). |
| **Active Account** | All accounts with their `InactSusWho` status: blank = Active, `ACC` = Default, `RFR` = Referral, `PND` = Pending, `ARC`/`CRP` = Inactive. "Active accounts" = not `ARC`/`CRP` (`USP_DASHBOARD`). |
| **Compliance** | Active accounts; **Non-Compliant** when a *major* deficiency is outstanding and not currently waived (vendors-with-major-deficiencies logic). Monthly trend from compliance snapshots (`tblInsuredStatusHistory`). |
| **Waived Deficiency** | Deficiency waivers (`InsDeficienciesWaivers`): effective / expiry dates, reason code, authoriser, remarks. Status Active / Future / Expired from the dates. |

Waiver reason codes and notice-day values are illustrative demo values (they are client-configured in the legacy system).

## Run it

Prerequisites: .NET SDK 9, Node.js 20.19+ (24 tested), and network access to the SQL Server in `ConnectionStrings:ReportingDb` (`backend/ReportingDashboard.API/appsettings.json`, currently `192.168.92.172` with a SQL login) — or use the in-memory mode. The app creates the `ReportingDashboard` database there on first start if it does not exist. **Settings → Reset demo data** (Administrator only) drops and re-creates that database.

```powershell
cd ReportingDashboard\backend
dotnet run --project ReportingDashboard.API --launch-profile http
```

```powershell
cd ReportingDashboard\frontend
npm install
npm start
```

* App: http://localhost:4200 (the dev server proxies `/api` to the API)
* API + Swagger: http://localhost:5180/swagger
* First start applies the EF Core migration and seeds the demo data.
* No SQL Server? Use the `inmemory` launch profile: `dotnet run --project ReportingDashboard.API --launch-profile inmemory`.

### Sign in

The app opens on the login page; every page and API endpoint (except `/api/health` and the public `/api/auth/*` endpoints) requires a signed-in session.

| User name | Email | Role |
|---|---|---|
| `demo.user` | `demo.analyst@example.com` | Analyst |
| `demo.manager` | `demo.manager@example.com` | Manager |
| `demo.admin` | `demo.admin@example.com` | Administrator (can reset demo data) |

Sign in with either the user name or the email. The password for these demo accounts is **not** in the frontend or the
database in plain text: it is the `Auth:DemoUserPassword` setting, in development
`backend/ReportingDashboard.API/appsettings.Development.json`. To use a different password, change that value and
restart the API — on startup the demo accounts are re-hashed whenever the configured value changes (and their lockout is cleared).
Outside development, supply it with user-secrets or the `Auth__DemoUserPassword` environment variable, and remove the
value from `appsettings.Development.json` before sharing the code.

* 5 failed attempts lock an account for 15 minutes; sign-in is rate-limited to 10 attempts per minute per IP.
* "Remember me" keeps the session for 14 days; otherwise the session ends with the browser (8-hour sliding idle timeout).
* Password resets are handled by the administrator (the "Forgot password?" link emails `Auth:AdminContactEmail`); there is no self-service registration or reset email.

### Enable live AI (Claude)

The key is read only by the backend and never sent to the browser.

```powershell
cd ReportingDashboard\backend\ReportingDashboard.API
dotnet user-secrets set "Ai:ApiKey" "<your Anthropic API key>"
```

Or set the `ANTHROPIC_API_KEY` environment variable. Without a key the app runs in clearly labelled **demo AI mode**. Model and
effort are configured under `Ai` in `appsettings.json` (default `claude-opus-5-5`, effort `low`, server-side refusal fallback on).

## Configuration (`backend/ReportingDashboard.API/appsettings.json`)

| Key | Default | Purpose |
|---|---|---|
| `ConnectionStrings:ReportingDb` | LocalDB `ReportingDashboard` | SQL Server connection |
| `Database:Provider` | `SqlServer` | `SqlServer` or `InMemory` |
| `Database:SeedOnStartup` | `true` | Seed demo data when the database is empty |
| `Database:CommandTimeoutSeconds` | `60` | SQL command timeout |
| `DemoData:InsuredCount` | `432` | Size of the generated demo data (tests use 140) |
| `Ai:Provider` / `Ai:Model` / `Ai:Effort` | `auto` / `claude-opus-5-5` / `low` | AI provider settings |
| `Cors:AllowedOrigins` | `http://localhost:4200` | Allowed browser origins |
| `RateLimits:AiPerMinute` | `40` | Rate limit for AI endpoints |

Reset demo data from **Settings → Reset demo data** (drops and re-creates the database, re-anchoring dates to today).

## Packaged build

```powershell
cd ReportingDashboard
.\build.cmd
```

Builds the Angular app (production), publishes the API (Release, self-contained win-x64, so the target machine needs no
.NET runtime) with the web app in `wwwroot`, and writes:

* `build\app\` — the runnable application (API + web app served together on one port)
* `build\run.cmd` — starts it on http://localhost:5200 and asks for the demo-account password
* `build\InsightReports-win-x64.zip` — the same, zipped for hand-over (includes `README.txt` with requirements and settings)

The package never contains `appsettings.Development.json` or any password: the demo password comes from the
`Auth__DemoUserPassword` environment variable or the `run.cmd` prompt. It needs SQL Server LocalDB on the machine (or
`Database__Provider=InMemory`). In Production the session cookie is Secure: fine on `http://localhost`, but serve it over
HTTPS when other machines connect. `npx tsx e2e/package-check.ts http://localhost:5200` (from `frontend`) smoke-tests a running package.

## Tests

```powershell
cd ReportingDashboard\backend
dotnet test
```

```powershell
cd ReportingDashboard\frontend
npm run test:ci
```

```powershell
cd ReportingDashboard\frontend
npm run e2e
```

The E2E suite (Playwright) uses the locally installed Microsoft Edge and starts the API / dev server if they are not running. A setup project signs in through the real API (password read from `E2E_DEMO_PASSWORD` or the development settings) and saves the session to `e2e/.auth/` (git-ignored); the login suite runs signed out.

## Documentation

* [PROJECT_ANALYSIS.md](PROJECT_ANALYSIS.md) — existing folder, legacy findings, architecture decision
* [documentation/ARCHITECTURE.md](documentation/ARCHITECTURE.md) — layers, database schema, query engine, security
* [documentation/API.md](documentation/API.md) — REST endpoints
* [documentation/AI.md](documentation/AI.md) — AI assistant, demo mode, Claude integration, safety
* [database/ReportingDashboard_schema.sql](database/ReportingDashboard_schema.sql) — idempotent schema script generated from the migration
