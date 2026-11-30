# Architecture

```
Angular 21 SPA ──/api (dev proxy)──▶ ASP.NET Core 9 API ──▶ Application services ──▶ EF Core 9 ──▶ SQL Server
(no secrets)                          controllers, validation,  report engine, analytics,   AppDbContext   (LocalDB / InMemory)
                                      rate limiting, Swagger    AI analysis, exports
                                                                AI orchestration ──▶ IAiProvider ─┬─ ClaudeAiProvider (Anthropic C# SDK)
                                                                                                └─ DemoAiProvider (deterministic)
```

## Backend projects

| Project | Contents |
|---|---|
| `ReportingDashboard.Domain` | Entities shaped like the legacy ODS Pro tables, status-code constants |
| `ReportingDashboard.Application` | Report catalog (metadata = single source of truth), safe query engine, validation, analytics, AI analysis, AI orchestration + demo parser, exports orchestration, dashboard, history, preferences, saved reports |
| `ReportingDashboard.Infrastructure` | `AppDbContext`, migration, deterministic seeder, export writers (ClosedXML, PDFsharp-MigraDoc 6.2.4, CSV, JSON, HTML), Claude provider, DI |
| `ReportingDashboard.API` | Controllers, `ApiResponse<T>` envelope, global exception handler, Swagger, CORS, rate limiting, health check, demo identity |
| `ReportingDashboard.Tests` | xUnit: validation, engine, analytics, AI parser/assistant safety, exports, API integration |

## Database schema

| Table | Legacy equivalent | Notes |
|---|---|---|
| `BusinessUnits` | `tblBus1` / `tblBus2` | Self-referencing master (region) / unit |
| `Customers` | client master | Owner of the vendor relationship |
| `Producers` | `ProducerMaster` | Agent / broker |
| `Carriers` | — | Insurance carriers on certificates |
| `Insureds` | `InsPolicyMaster` | Vendor account; `StatusCode` = `InactSusWho`, `StatusDate` = `InActSusDate` |
| `Policies` | coverage lines | Insurance type, policy, carrier, dates, limit |
| `DeficiencyMasters` | `DeficiencyMaster` + `tblMajorMinor` | Name, category, Major/Minor |
| `Deficiencies` | `InsDeficiency` | Outstanding deficiency: insurance type, policy, required / actual, expiry, producer |
| `Waivers` | `InsDeficienciesWaivers` | One per deficiency/vendor: dates, reason code, authoriser, remarks |
| `StatusHistory` | `tblInsuredStatusHistory` | Monthly compliance snapshots |
| `NoticeParams` | `NOTICEPARAM` | `NCNSDays` per vendor type (`All` = fallback) |
| `Users`, `ColumnPreferences`, `SavedReports`, `ReportRuns` | — | App users, per-user layouts, saved views, history/audit |

All foreign keys are `RESTRICT`; indexes cover status and date columns used by filters. Schema script: `database/ReportingDashboard_schema.sql`.

## Report engine (no SQL is ever built from input)

* Each report = `ReportMetadata` (columns, types, operators, KPIs, charts, quick-filter columns, documented rule) + an EF Core projection into a flat row type.
* Requests use a structured `ReportQuery` (search, filters `{field, operator, value(s)}`, sort, paging). `QueryValidator` checks every field and operator against metadata and parses values (numbers, enum options, ISO dates or tokens such as `today+30`, `startOfMonth`).
* Filters / sort compile into LINQ expression trees over whitelisted properties; values are wrapped so EF Core emits SQL **parameters**.
* Computed columns: *days until* (days to expiration) and *days since* (days in default) are rewritten to their date column so they stay server-side; aggregated columns can supply a provider-portable custom predicate (correlated `EXISTS`).
* Paging, counts, group-by, sum, distinct-count all run in the database. Page size ≤ 500; exports ≤ 50,000 rows (PDF ≤ 5,000).

## Analytics and AI analysis

* `ReportAnalyticsService` computes KPI cards and charts from the rows matching the current query. Every chart point carries the filter it represents, so clicking a KPI, bar, slice or point applies that filter to every section.
* `ReportAiAnalysisService` derives executive summary, key findings, trends, business-unit comparison, unusual patterns, risk indicators and recommendations from those aggregates. With a Claude key, Claude only rewrites the executive summary from the computed facts.

## Frontend

`core/` (API client, models, column-layout logic, formatting, preferences, speech, stores), `shared/` (report grid with resize / reorder / auto-fit, column manager, filter bar, analytics KPI / chart / AI-analysis components, export menu, chart wrapper), `layout/` (shell), feature pages: dashboard, reports (list + Overview / Report Data / AI Analysis), AI assistant, voice search, history, saved reports, column configuration, preferences, settings.

Library choices: Angular Material 21; **Chart.js 4** (MIT) instead of ECharts — supports the required click-to-filter interactions with a smaller bundle; a **custom grid** instead of AG Grid — AG Grid Community (MIT) lacks the server-side row model (Enterprise licence), and the custom grid provides server-side paging/sort plus every required column feature.

## Security

API keys only on the server (user-secrets / env var); structured queries only, validated server-side; parameterised SQL; CORS allow-list; rate limiting on AI and admin endpoints; CSV formula-injection neutralised; error responses hide internals outside Development; `ICurrentUser` reads the signed-in user from the auth cookie's claims.

### Authentication

* ASP.NET Core cookie authentication; a fallback authorization policy makes every endpoint require a signed-in user unless marked `[AllowAnonymous]`.
* Passwords are hashed with ASP.NET Core Identity's `PasswordHasher` (PBKDF2-HMAC-SHA512, per-user salt, 100k iterations, format v3); plaintext is never stored. Hashes are upgraded on sign-in if the format changes.
* `AuthService` validates credentials server-side: generic failure message, a dummy hash check for unknown users (similar timing), lockout after 5 failures for 15 minutes, disabled accounts rejected. `OnValidatePrincipal` re-checks on each request that the account still exists and is active, so disabling a user ends their sessions.
* Session cookie `rd.session`: HttpOnly (not readable by JavaScript), SameSite=Strict (also the CSRF defence for this same-origin SPA), Secure outside Development, 8-hour sliding expiry; "Remember me" makes it persistent for 14 days. API calls return 401/403 instead of redirects.
* Login is rate-limited per IP; the admin demo-data reset requires the Administrator role.
* Demo accounts get their hash from the `Auth:DemoUserPassword` setting at startup (`DemoCredentialsBootstrapper`); without it they cannot sign in.
* Frontend: `authGuard` protects the shell and all report routes (redirecting to `/login?returnUrl=…`), `guestGuard` keeps signed-in users off the login page, `sessionInterceptor` sends the user back to login when any data call returns 401, and the return URL is restricted to in-app paths (no open redirects). No token or secret is held in Angular.
