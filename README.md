# KeywordLab

Local-first, zero-cost keyword research workspace (personal use). Next.js 15 + React 19 + PostgreSQL + Prisma. Search volume and SERP data are only ever shown from real, labelled sources — the app never invents metrics and never scrapes Google search results.

## Installation

1. Requirements: Node.js 20+, PostgreSQL 14+.
2. Copy `.env.example` to `.env` and set `DATABASE_URL`.
3. `npm install`
4. `npx prisma migrate deploy` (applies all migrations; a fresh database needs nothing else)
5. `npm run dev` → http://localhost:3000

## Environment configuration

All provider credentials are optional; features degrade honestly when absent. Never commit credentials — set them in `.env` (or your shell), never in source files.

| Variable | Provider | Purpose |
|---|---|---|
| `DATABASE_URL` | — | PostgreSQL connection (required) |
| `GOOGLE_ADS_CUSTOMER_ID`, `GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET`, `GOOGLE_ADS_REFRESH_TOKEN` | Google Ads | Verified search volume, competition, top-of-page bids, monthly volume history |
| `GOOGLE_ADS_LOGIN_CUSTOMER_ID` | Google Ads | Optional manager account |
| `GSC_CLIENT_ID`, `GSC_CLIENT_SECRET`, `GSC_REFRESH_TOKEN`, `GSC_SITE_URL` | Google Search Console | Queries/positions for your verified properties |
| `SERP_EXTERNAL_ENDPOINT`, `SERP_EXTERNAL_API_KEY` | External SERP provider | Live full-SERP lookups (paid, your own subscription) |

`GET /api/metrics/status` and `GET /api/serp/status` show the checklist (env var names only — values are never returned to the client).

## Database setup

PostgreSQL on the default configured host/port (project uses localhost:5433). Options: Docker Compose, or a local data directory (`initdb -D .pgdata && pg_ctl -D .pgdata -l .pgdata/postgresql.log -o "-p 5433" start`). The `keywordlab` role needs `CREATEDB` so `prisma migrate dev` can create its shadow database. All migrations live in `prisma/migrations/`; `npx prisma migrate dev --name <name>` creates new ones.

## API provider setup

- **Google Ads**: enable the Google Ads API in your Google Cloud project, create an OAuth client + refresh token, and set the four required vars. Developer tokens are no longer required (sunset 2026-09-09); access is tied to the Cloud project that owns the OAuth client. Requests are batched (50 terms), TTL-cached 7 days, and spaced 300 ms.
- **Google Trends**: free, no key. Interest (0–100 relative index) is cached 12 h via `ProviderCache` and never presented as search volume. Google rate limits may return 429 — failures are shown honestly.
- **Google Search Console**: OAuth like Ads plus `GSC_SITE_URL` (`sc-domain:example.com` or `https://example.com/`). Works only for properties you verify.
- **External SERP provider**: point `SERP_EXTERNAL_ENDPOINT` at any permitted HTTPS endpoint returning SerpAPI-style `organic_results`; lookups are rate-limited to one snapshot per keyword per 6 h unless forced.

## Testing instructions

- `npm test` – all suites: unit tests (pure logic) + database roundtrip tests (run when PostgreSQL is reachable) + API integration tests (run when the dev server is up on :3000, skipped otherwise).
- `npm run test:integration` – database + integration suites only.
- `npm run test:e2e` – HTTP-level end-to-end walk of every page and the main user flows against the running dev server.
- `npm run lint`, `npm run build` – static checks and production build.

## Troubleshooting

- **"Cannot find module './NNN.js'" or sudden 500s after `npm install`/`npm run build`** – the `.next` cache is corrupted (usually a build ran while `next dev` was up). Stop the dev server, `rm -rf .next`, restart.
- **React Client Manifest errors / transient 500s** – restart `next dev` after any `npm install`.
- **`prisma migrate dev` fails with "permission denied to create database"** – grant the role: `ALTER ROLE keywordlab CREATEDB;`.
- **Google Trends 429s** – expected occasionally; the UI shows the honest failure and cached data. Retry later.
- **Everything shows "no data"** – providers are optional; check `Settings` → credential checklist, then queue refresh jobs from `/database`.

## Security model

- **Row Level Security**: enabled **and forced** on every application table (migration `20261113000000_enable_rls`). The app connects as the `keywordlab` role, which holds a single full-access policy (`keywordlab_app_access`); any other role gets zero rows. Superusers bypass RLS by PostgreSQL design.
- **Rate limiting**: every state-changing and provider-facing endpoint is rate limited (see `RATE_LIMITS` in `lib/rateLimit.js`); responses are 429 with `Retry-After`. A dev-only `POST /api/dev/rate-limit-reset` clears windows (404 in production).
- **Safe errors**: user-facing validation messages pass through as 400; Prisma/internal errors are masked as generic 503 messages (`lib/http.js`) so database internals never reach the client.
- **Secrets**: `.env` is gitignored; status endpoints return env var **names** only, never values; no `NEXT_PUBLIC_*` secrets exist; nothing reads credentials outside `lib/providers/*` and `lib/{metrics,serp,jobs,trends,database}.js`.
- **Optional access gate**: no authentication by design (single-user local app). If you expose the app beyond localhost, set `APP_ACCESS_TOKEN` — `middleware.js` then requires the `x-app-token` header on every mutating API request (401 otherwise; reads stay open).
- **Destructive operations**: updates/deletes verify existence first and fail with clear messages ("Collection not found.", …); with the token gate enabled they are additionally protected from unauthorized mutation.
- **Ownership note**: because there is no authentication, per-user row ownership cannot be enforced — all stored data belongs to the single local operator. Add real auth before any multi-user deployment.

## Known limitations

- No authentication: the app is designed for local single-user use. Do not expose port 3000 to the internet without adding an auth layer.
- No reports/exports yet (the `/reports` module is a stub; the Week 7 milestone was never specified).
- SERP history and domain comparison depend on imported data or a configured external provider; there is deliberately no Google scraping.
- Search Console position history only covers your own verified properties (Google does not expose competitors' data).
- Rate limiting is in-memory per process (resets on server restart; fine for single-user local use).

## Scripts

- `npm run dev` – start the development server on port 3000.
- `npm run build` / `npm start` – production build and server.
- `npm test` – all Vitest suites (unit + database + API integration; database/integration tests skip automatically when their dependencies are down).
- `npm run test:integration` – database + API integration suites only.
- `npm run test:e2e` – HTTP-level end-to-end walk (requires `npm run dev` running).
- `npm run lint` – ESLint (`next/core-web-vitals` rules, flat config).
- `npm run db:migrate` / `npm run db:deploy` – Prisma migrations (dev / apply).

## Architecture

- `app/` – Next.js App Router pages and API route handlers (`/api/health`, `/api/keywords`, `/api/projects`, `/api/overview`).
- `components/` – `AppShell` (sidebar, dark mode), `OverviewDashboard`, `ModulePage` (placeholder for later-week modules), `ui.js` (reusable primitives: `PageHeader`, `Card`, `StatCard`, `Button`, `TextField`, `SelectField`, `Alert`, `EmptyState`, `Loading`, `DataTable`, `SourceBadge`).
- `lib/` – modular services: `db.js` (Prisma client), `keywords.js`, `projects.js`, `overview.js`, `markets.js`, `sources.js` (metric source labelling), `nav.js`.
- `prisma/` – schema with `User`, `Project`, `Keyword`, `KeywordMetric`, `ProjectKeyword`, `KeywordResearchJob`, `ApiUsage`, `SerpResult`, `KeywordTrend` models; initial migration applied.
- `tests/` – Vitest suites covering overview counts, source labelling, markets, and navigation structure.

## Data integrity rules

- Verified source metrics, third-party estimates, internally calculated metrics, and sample data are labelled separately (`lib/sources.js`).
- Estimated or sample data is never presented as Google search volume.
- Opportunity scores and search volumes stay empty until a real provider returns them.

## Keyword discovery engine (Week 2)

Provider-based architecture in `lib/providers/`:

- `google_autocomplete` – free Google Suggest endpoint (no key). Modes: `related`, `questions` (who/what/when/…), `alphabet` (a–z expansion).
- `google_trends` – best-effort related queries via the unofficial Trends widget API; reports honest failure (e.g. HTTP 429) instead of pretending.
- `local_combinations` – deterministic long-tail modifiers generated locally, no network.

The orchestrator (`lib/discovery.js`) normalizes terms, deduplicates case-insensitively, merges sources/kinds per term, caps results at 300, spaces outbound requests (150 ms), caches provider responses per `(provider, seed, language, country, modes)` in `SuggestionSnapshot` for 24 h, and logs every provider call in `ApiUsage`. Suggestions are never presented as confirmed Google searches.

## Keyword metrics (Week 3)

Provider-based metrics in `lib/providers/`:

- `googleAds` – verified metrics via `KeywordPlanIdeas.generateKeywordHistoricalMetrics` (avg monthly searches, competition, competition index, low/high top-of-page bids, monthly volume history). OAuth2 refresh-token flow, retry on 429/5xx, constant-ID mappings for all supported markets and languages (US 2840, GB 2826, PK 2586, CA 2124, AU 2036; en 1000, ur 1041, …). Never called until all four required env vars are set. Developer tokens were sunset by Google (2026-09-09) and are not required.
- `trendsInterest` – free Google Trends interest (0–100 relative index) as an explicitly labelled third-party estimate, never search volume; stops politely on rate limits.

`lib/metrics.js` persists everything in `KeywordMetric` (per metric kind, with `verified`/`third_party` source attribution and `capturedAt` freshness), enforces per-provider TTLs (Ads 7 days, Trends 24 h), 300 ms request spacing, 50-term batches, and case-insensitive normalization. `GET /api/metrics/status` reports the credential checklist (env vars only, never their values); `POST /api/metrics` returns per-term summaries where unavailable metrics are honestly `null`.

## SEO intelligence engine (Week 4)

All intelligence is internally calculated and labelled `internal` in `KeywordMetric`:

- **Search intent** (`lib/intelligence/intent.js`) – transparent, rules-based classification into informational / navigational / commercial investigation / transactional, with confidence and the exact matched rules returned and persisted.
- **Keyword difficulty** (`lib/intelligence/difficulty.js`) – 0–100 model from stored SERP composition (exact-phrase titles, top-position exact matches, snippet density, domain concentration). Backlink factors apply only when a real provider supplies them; without stored SERP results the model reports `insufficient_data` instead of a misleading score. With SERP data but no backlinks the score is labelled `limited` (SERP-only).
- **Opportunity score** (`lib/intelligence/opportunity.js`) – configurable weighted blend (default volume 0.5, competition 0.3, intent 0.2) of log-scaled real search volume, inverted competition index/level, and intent class. Requires real volume data; otherwise `insufficient_data`. Every score ships with a plain-language explanation.
- **Clustering** (`lib/intelligence/clustering.js`) – exact, phrase (stemmed token Jaccard ≥ 0.6 plus strict Fuse.js typo matching), topic (dominant shared token), and intent grouping via union–find. Unrelated topics can never chain into one cluster.
- **Long-tail analysis** (`lib/intelligence/longtail.js`) – specificity scoring (token count, modifiers, clear intent) and a `lowerVolume` flag that is only set when real volume data exists.

API: `POST /api/intelligence` (per-keyword analysis, persists intent/opportunity/difficulty as internal metrics) and `POST /api/intelligence/clusters` (four modes over stored keywords). UI: `/difficulty` and `/clustering`.

## SERP and competitor research (Week 5)

SERP snapshots are stored per keyword in `SerpResult` (rank, URL, title, snippet, source, capturedAt). Every import or live lookup creates a new snapshot, so history and change tracking are automatic. Provenance is always labelled via `labelSerpSource` (`lib/sources.js`):

- **Live SERP data** – optional generic external provider (`lib/providers/serpExternal.js`, SerpAPI-style). Only runs when `SERP_EXTERNAL_ENDPOINT` + `SERP_EXTERNAL_API_KEY` are set; lookups are rate-limited to one snapshot per keyword per 6 h unless `force=true`. KeywordLab never scrapes Google search results and never bypasses search engine protections.
- **Google Search Console** (`lib/providers/googleSearchConsole.js`) – official webmasters API with OAuth2: keyword discovery (queries/impressions/clicks/position, last 28 days, stored as verified `gsc_*` metrics) and daily position history for a query (stored as `KeywordTrend` rows). Works only for properties verified with Google; missing env vars: `GSC_CLIENT_ID`, `GSC_CLIENT_SECRET`, `GSC_REFRESH_TOKEN`, `GSC_SITE_URL`.
- **User-supplied URLs** – paste ranking URLs (one per line, optional `1. <url> | Title` format) into the SERP Explorer; max 50 rows per snapshot, invalid lines are skipped and reported.
- **Historical cached data** – any snapshot older than the newest one is labelled historical.

Orchestrator `lib/serp.js`: import parsing/validation, snapshot storage, snapshot diffing (`added` / `removed` / `moved` between the two newest snapshots), domain aggregation across all stored snapshots, and internal top-page analysis (rank 1–3: title/URL keyword coverage, title length). API: `POST /api/serp` (lookup), `POST /api/serp/import`, `GET /api/serp/history` (snapshots + changes), `POST /api/serp/analyze`, `GET /api/serp/status`, `GET /api/competitors` (domain comparison), `POST /api/competitors/gsc` (keyword discovery and position history). UI: `/serp` (status cards, lookup, import, history with change summary, top-page analysis) and `/competitors` (domain table, Search Console discovery, position history).

## Trends and keyword database (Week 6)

A reusable personal keyword intelligence database (`lib/database.js`, `lib/trends.js`, `lib/jobs.js`, `lib/cache.js`):

- **Keyword database** – `/database` lists stored keywords with search/market filters (case-insensitive `contains`), volume/competition/interest summaries, collection and project membership, SERP snapshot counts, and trend-point counts. Keyword detail shows the full metric history (every `KeywordMetric` row with source + capturedAt), research/search history per term, and stored trend series. Country comparison (`GET /api/database?compare=term`) shows the same term across stored markets.
- **Monthly metrics history** – Google Ads monthly volume history is persisted into `KeywordTrend` (`google_ads`, one row per month) alongside Trends interest series (`google_trends`) and Search Console positions (`gsc`).
- **Trend visualization** – `/trends` renders per-source Recharts line charts only from stored `KeywordTrend` rows; Trends interest is always labelled a relative 0–100 index, never search volume. Refreshes go through the provider cache.
- **Collections** – named keyword collections (`KeywordCollection` + `CollectionKeyword`): create, add/remove selected keywords, view contents, delete.
- **Data freshness** – computed locally per metric kind against the same provider TTLs used to avoid repeat requests; UI chips show fresh / stale / no data. Nothing is refreshed silently.
- **API result caching** – generic `ProviderCache` table (`lib/cache.js`): deterministic keys, TTL-based expiry, cache hits logged as `cached` in `ApiUsage`; Trends refreshes within 12 h never re-hit Google. Expired rows can be purged.
- **Background research jobs** – `metrics_refresh` / `trends_refresh` jobs queue in `KeywordResearchJob` and are processed sequentially in-process with 300 ms spacing (no daemon, no scraping); failures keep their honest error message.
- **Indexes** – migration `week6_keyword_database` adds `KeywordMetric(keywordId, metricKind)`, `KeywordMetric(source, capturedAt)`, `SerpResult(keywordId, capturedAt)`, `KeywordTrend(keywordId, period)`, `KeywordResearchJob(status, createdAt)` + `(query)`, `Keyword(apiUpdated)` and collection join indexes for efficient queries.

## Phase 2 — personal research workflow

A Phase 2 hardening pass (`docs/PHASE2_AUDIT.md` records the audit and plan) improved the core research loop without changing the honest-metrics model:

- **Multi-seed bulk discovery** – `/suggestions` accepts up to 10 seeds (one per line or comma-separated). Providers run per seed with the same spacing/caching; results merge across seeds with cross-seed dedup (`lib/discovery.js` `parseSeeds`, `runBulkDiscovery`). Each suggestion lists the seeds that produced it, and provider chips summarize per-seed outcomes ("3 ok · 1 failed"). A failing seed or provider never blocks the others.
- **CSV and JSON export** – `GET /api/export?scope=database|collection|project&format=csv|json` (`lib/export.js`, paginated up to 1000 rows) plus a real `/reports` page. Exported cells hold only stored data: empty cells mean the metric was never captured; `volume_source` and `volume_freshness` travel with every row. Nothing is estimated during export.
- **Saved keywords** – `/saved` lists `ProjectKeyword` rows with `saved: true` across projects, with select-all/bulk "remove from project" (the stored keyword and its history are kept). Backed by `GET/DELETE /api/saved`.
- **Keyword removal** – `DELETE /api/keywords` removes stored keywords in bulk (metrics/SERP/trend history cascade by schema design). `/explorer` now has row selection, a client-side filter box, sortable columns, and bulk remove.
- **Bug fixed during the audit** – `summaryForRows` previously returned competition/index/bid fields as raw `{value, source}` objects; it now unwraps plain values (and adds bid fields), so tables and exports show real values instead of `[object Object]`.

## Search volume estimation model (Phase 2)

When no verified volume exists but Google Trends interest is stored, `lib/estimate.js` produces a clearly-labelled estimate instead of "unavailable":

- **Methodology (fixed and documented):** the freshest stored Trends interest index (0–100, a *relative* popularity rank — never volume) is mapped through a fixed calibration to one of eight wide, overlapping monthly-search bands (e.g. interest 30 → 500–5,000/month). Relative interest cannot pin down absolute volume, so bands are deliberately wide.
- **Confidence is always `very_low`** and every estimate says so wherever it appears (`/database` list + detail card, `/explorer` chips, opportunity explanations, export column). Verified volume always takes precedence and hides the estimate.
- **Provenance travels with the estimate:** inputs (the exact interest row used, with source + `capturedAt` + staleness), the methodology sentence, and the estimation timestamp are returned by the API, rendered in the keyword detail, and persisted as an internal `volume_estimate` metric by the intelligence engine (raw payload keeps range, inputs, methodology).
- **Zero interest or no data → "Search volume unavailable."** The model refuses to guess.
- **Opportunity engine** accepts estimated demand: without verified volume it scores from the band midpoint, returns `state: "estimated"` with `estimateSource: google_trends_calibration`, and its explanation explicitly says the points come from an estimate, "not verified volume".
