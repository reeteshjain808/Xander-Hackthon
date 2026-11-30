# REST API

Base URL `http://localhost:5180/api` · Swagger UI `http://localhost:5180/swagger`. JSON responses use
`{ success, data, message, errors[], traceId }`; validation errors return **400**, unknown resources **404**, rate limits **429**.

**Authentication.** Every endpoint requires a session cookie (`rd.session`: encrypted, HttpOnly, SameSite=Strict, Secure outside
Development) except `/health` and the anonymous `/auth/*` endpoints below; without it the API returns **401**.

| Method | Path | Purpose |
|---|---|---|
| POST | `/auth/login` | `{userNameOrEmail, password, rememberMe}` → user. **400** missing fields · **401** generic "Invalid email/user name or password." (same for unknown users) · **423** locked (5 failures → 15 min) · **403** disabled · **429** more than 10 attempts/min per IP |
| POST | `/auth/logout` | Clears the session cookie |
| GET | `/auth/session` | Always 200: `{authenticated, user?}` (used by the SPA's route guards) |
| GET | `/auth/me` | Signed-in user, or 401 |
| GET | `/auth/config` | Administrator contact email, SSO flag (false), session / remember-me / lockout policy |

Report ids: `insurance-default`, `active-accounts`, `compliance`, `waived-deficiencies`.

| Method | Path | Purpose |
|---|---|---|
| GET | `/dashboard/summary` | Five clickable cards (each with `reportId` + `filters`), 12-month trends, business-unit statistics, recently accessed / generated reports, recommendations |
| GET | `/reports` | Report list with record counts and usage |
| GET | `/reports/{id}` | Metadata: columns, types, operators, KPIs, charts, quick-filter columns, selection rule |
| GET | `/reports/{id}/summary?q=` | KPI cards for the view (`q` = JSON `{search, filters}`) |
| GET | `/reports/{id}/analytics?q=` | KPIs + charts; every chart point includes its drill-down filter (POST variant takes the query in the body) |
| POST | `/reports/{id}/search` | Filtered, sorted, paginated rows |
| POST | `/reports/{id}/export` | File download. Body: `format` (xlsx, pdf, csv, json, html), `kind` (data / analytics), `query`, `columns` [{key, width}] in display order, `title` |
| POST | `/reports/{id}/ai-analysis` | AI analysis of the view (body = query) |
| GET | `/filters/{id}` | Filterable fields, operators and lookup values |
| GET / DELETE | `/columns/{id}` | Get / reset the user's column layout |
| GET | `/columns/{id}/default` | Default layout |
| POST | `/columns/preferences` | Save `{reportId, columns:[{key, visible, width, order}]}` |
| POST | `/ai/query` | `{text, source: ai/voice, context?: {reportId, query}, pageSize}` → interpretation, validated query, rows, analytics, AI analysis, intent (`query` / `followUp` / `analysis`) |
| POST | `/ai/insights` | `{reportId, query}` → AI analysis (alias) |
| GET | `/ai/status` | Live vs demo mode (never returns the key) |
| GET / POST / PUT / DELETE | `/saved-reports[/{id}]` | Saved views; `POST /saved-reports/{id}/run` marks a run |
| GET / DELETE | `/history` | Run / export / AI history (filter by `reportId`, `source`) |
| POST | `/admin/demo-data/reset` | Re-create demo data (**Administrator** role only, otherwise 403) |
| GET | `/health` | Health check (anonymous) |

## Filter specification

```json
{ "field": "daysToExpiration", "operator": "between", "value": "0", "valueTo": "30" }
```

Operators by type — text: `eq neq contains startsWith endsWith in isEmpty isNotEmpty`; enum: `eq neq in`; number/currency: `eq neq gt gte lt lte between`;
date: `eq gt gte lt lte between` (+ `isEmpty isNotEmpty` when nullable). Date values accept `yyyy-MM-dd` or tokens: `today`, `today±N`,
`startOfWeek`, `startOfMonth`, `endOfMonth`, `startOfLastMonth`, `endOfLastMonth`, `startOfNextMonth`, `endOfNextMonth`, `startOfYear`, `endOfYear`, `startOfLastYear`, `endOfLastYear`.
