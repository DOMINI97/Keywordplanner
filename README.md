# KeywordLab

Local-first keyword research workspace. Week 1 stores projects and keywords in PostgreSQL and does not invent search volume.

## Run

1. Copy `.env.example` to `.env`.
2. Start PostgreSQL on port 5433 (`docker compose up -d`, or a local data directory such as `.pgdata` initialised with `initdb`).
3. `npm install`
4. `npx prisma migrate deploy`
5. `npm run dev`

Search volume stays blank until an optional provider is configured. Google Ads is never called without credentials.

## Scripts

- `npm run dev` – start the development server on port 3000.
- `npm run build` / `npm start` – production build and server.
- `npm test` – Vitest unit tests (pure library logic, no database needed).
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

- `googleAds` – verified metrics via `KeywordPlanIdeas.generateKeywordHistoricalMetrics` (avg monthly searches, competition, competition index, low/high top-of-page bids, monthly volume history). OAuth2 refresh-token flow, developer-token headers, retry on 429/5xx, constant-ID mappings for all supported markets and languages (US 2840, GB 2826, PK 2586, CA 2124, AU 2036; en 1000, ur 1041, …). Never called until all five required env vars are set.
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
