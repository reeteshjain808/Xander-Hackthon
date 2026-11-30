# AI assistant, analysis and voice search

## Flow

1. User asks (typed or spoken) — optionally with the **context** of the report view they have open.
2. The provider turns the text into a structured plan: report id, filters, sort, search, analytics (`groupBy`, `periodCompare`, `compareGroups`).
3. The server validates every field / operator / value against report metadata; invalid parts are dropped and reported as warnings.
4. The validated query runs through the normal report engine (parameterised SQL). AI-generated SQL is never executed.
5. Analytics and the AI analysis are computed from the matching rows; the answer shows rows, charts and insights with drill-down.

Supported examples: "Show all active accounts", "Find non-compliant vendors", "Show waived deficiencies", "Find insurance defaults by
business unit", "Show certificates expiring within 30 days", "Compare compliance across business units", "Summarize the currently
opened report", follow-ups such as "only the ones in Construction Services".

## Modes

* **Demo (default, no key):** `DemoQueryParser` — deterministic keyword / pattern rules grounded in metadata and lookup values.
  Responses and insights are labelled *Demo*.
* **Live (Claude):** `ClaudeAiProvider` uses the official Anthropic C# SDK (`Anthropic` NuGet), model `claude-opus-5-5`,
  structured outputs (JSON schema) for the plan, effort `low`, server-side refusal fallback. The prompt contains report metadata,
  operators, date tokens, legacy report rules and lookup values — **no customer or insured records**. For summaries Claude receives
  only the computed facts and is told not to add numbers. Any failure falls back to the demo parser with a visible warning.

## AI Analysis sections

Executive summary · key findings (KPIs, largest groups) · important trends (last month vs previous month and 3-month average) ·
business-unit comparison (highest / lowest volume or compliance rate) · unusual patterns (monthly spikes, concentration, wide gaps) ·
risk indicators (report-specific, e.g. open major defaults, compliance rate below 85%, waivers expiring within 30 days) ·
recommendations. Thresholds are display heuristics, not business rules.

## Voice search

Browser Web Speech API (Chrome, Edge, Safari): microphone button, live interim text, editable recognised text, then the AI query.
Unsupported browsers and blocked microphones show a clear message and the text box still works. Audio never reaches the server.
