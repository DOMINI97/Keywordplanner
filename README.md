# KeywordLab

Local-first, zero-cost keyword research workspace (personal use). Next.js 15 + React 19 + PostgreSQL + Prisma. Search volume and SERP data are only ever shown from real, labelled sources — the app never invents metrics and never scrapes Google search results.

## Installation

1. Requirements: Node.js 20+, PostgreSQL 14+, Python 3.11+ for the Google Trends service.
2. Copy `.env.example` to `.env` and set `DATABASE_URL` (and `AUTH_SECRET`).
3. `npm install`
4. `npx prisma migrate deploy` (applies all migrations; a fresh database needs nothing else)
5. Optional Trends service: run `npm run trends:setup` once to create its virtualenv. `npm run dev` then starts `python-trends` automatically (set `TRENDS_AUTOSTART=0` to skip, or run `npm run trends:dev` on its own).
6. `npm run dev` → http://localhost:3000. You can try **Explorer** as a guest with 5 free keywords, then create an account to keep them. Use **Trends** after signing in.

## Environment configuration

All provider credentials are optional; features degrade honestly when absent. Never commit credentials — set them in `.env` (or your shell), never in source files.

| Variable | Provider | Purpose |
|---|---|---|
| `DATABASE_URL` | — | PostgreSQL connection (required) |
| `AUTH_SECRET` | — | HMAC secret for signed session cookies and the guest-IP quota hash (use a long random value) |
| `GOOGLE_ADS_CUSTOMER_ID`, `GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET`, `GOOGLE_ADS_REFRESH_TOKEN` | Google Ads | Verified search volume, competition, top-of-page bids, monthly volume history |
| `GOOGLE_ADS_LOGIN_CUSTOMER_ID` | Google Ads | Optional manager account |
| `GSC_CLIENT_ID`, `GSC_CLIENT_SECRET`, `GSC_REFRESH_TOKEN`, `GSC_SITE_URL` | Google Search Console | Queries/positions for your verified properties |
| `SERP_EXTERNAL_ENDPOINT`, `SERP_EXTERNAL_API_KEY` | External SERP provider | Live full-SERP lookups (paid, your own subscription) |
| `DATAFORSEO_LOGIN`, `DATAFORSEO_PASSWORD` (or `DATAFORSEO_API_KEY`) | DataForSEO | Live Google SERPs, third-party search volume/competition/CPC, monthly history and Labs keyword difficulty |
| `TRENDS_API_URL`, `TRENDS_API_KEY` | Python Trends service | Server-only URL + shared key for `python-trends` (never exposed to the browser) |
| `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, `OLLAMA_TIMEOUT_MS`, `OLLAMA_THINK` | Ollama (local AI) | Local LLM endpoint, default model, timeout and whether thinking stays enabled (default `false` for fast structured JSON) |
| `GEMINI_API_KEY` (or `GOOGLE_GENERATIVE_AI_API_KEY`), `GEMINI_MODEL`, `GEMINI_TIMEOUT_MS` | Google Gemini (cloud AI) | Cloud LLM for AI keyword suggestions; the key stays server-side |
| `AI_PROVIDER_MODE`, `AI_DEFAULT_PROVIDER`, `AI_FALLBACK`, `AI_CACHE_TTL_MS` | Hybrid research | Server defaults for provider selection, fallback, and AI response cache |
| `RESEARCH_MAX_KEYWORDS`, `RESEARCH_GOOGLE_ADS_TERMS`, `RESEARCH_CACHE_TTL_MS` | Hybrid research | Per-run limits and research-result cache lifetime |

`GET /api/metrics/status` and `GET /api/serp/status` show the checklist (env var names only — values are never returned to the client).

## Database setup

PostgreSQL on the default configured host/port (project uses localhost:5433). Options: Docker Compose, or a local data directory (`initdb -D .pgdata && pg_ctl -D .pgdata -l .pgdata/postgresql.log -o "-p 5433" start`). The `keywordlab` role needs `CREATEDB` so `prisma migrate dev` can create its shadow database. All migrations live in `prisma/migrations/`; `npx prisma migrate dev --name <name>` creates new ones.

## API provider setup

- **Google Ads**: enable the Google Ads API in your Google Cloud project, create an OAuth client + refresh token, and set the four required vars. Developer tokens are no longer required (sunset 2026-09-09); access is tied to the Cloud project that owns the OAuth client. Requests are batched (50 terms), TTL-cached 7 days, and spaced 300 ms. Regenerate a refresh token with `npm run ads:auth`; `http://127.0.0.1:53682/oauth2callback` must be an authorised redirect URI. Current verified state (2026-12-11): the redirect URI is accepted and the refresh token exchanges successfully, but the account only has **explorer** developer access, so `generateKeywordHistoricalMetrics` returns `403 DEVELOPER_TOKEN_NOT_APPROVED` — apply for Basic or Standard access. Also unset `GOOGLE_ADS_LOGIN_CUSTOMER_ID` unless it is the actual manager of the client account; a non-manager value turns the error into `USER_PERMISSION_DENIED`. The provider targets the current **v26** REST route: `POST /v26/customers/{id}:generateKeywordHistoricalMetrics` with `keywords`, `geoTargetConstants`, `language`, and `keywordPlanNetwork: "GOOGLE_SEARCH"`.
- **Google Trends**: two paths. The in-app provider (`lib/providers/trendsInterest.js`) stores interest history only. The full research module calls the FastAPI service in `python-trends/` for interest, regions, related queries/topics, suggestions and trending. The service supports **SerpApi** (documented commercial Google Trends API, recommended) and **PyTrends** (free, unofficial, experimental). Scores are relative indices (0–100) normalized per request — never search volume, and never comparable across separate requests. Failures are surfaced honestly and cached data is preserved. See `python-trends/README.md`.
- **Google Search Console**: OAuth like Ads plus `GSC_SITE_URL` (`sc-domain:example.com` or `https://example.com/`). Works only for properties you verify.
- **DataForSEO** (recommended when configured): set the API login/password from `https://app.dataforseo.com/api-access` as `DATAFORSEO_LOGIN` + `DATAFORSEO_PASSWORD`, or put `login:password` (or its Base64 form) in `DATAFORSEO_API_KEY`. DataForSEO uses HTTP Basic auth; no extra auth call is made. When present it supplies live Google organic SERPs (`/v3/serp/google/organic/live/advanced`), third-party search volume/competition/CPC and monthly history (`/v3/keywords_data/google_ads/search_volume/live`) and Labs keyword difficulty (`/v3/dataforseo_labs/google/bulk_keyword_difficulty/live`). SERP requests enable `resolve_goto_urls` so Google's encrypted `/goto` redirects are replaced with real destination URLs; this can add significant latency (live lookups may take up to ~2 minutes and are cached for 6 h). Requests go through per-provider budgets and failures fall back to stored data. DataForSEO is preferred over the generic external SERP endpoint when both are configured.
- **External SERP provider**: point `SERP_EXTERNAL_ENDPOINT` at any permitted HTTPS endpoint returning SerpAPI-style `organic_results`; lookups are rate-limited to one snapshot per keyword per 6 h unless forced.
- **Ollama (local AI)**: install and start Ollama, then `ollama pull llama3.2` (or your preferred model) and set `OLLAMA_BASE_URL` + `OLLAMA_MODEL`. The endpoint is read only from the server environment so users cannot point it at arbitrary hosts (SSRF protection). Requests use structured JSON output with timeout, retry and schema validation.
- **Google Gemini (cloud AI)**: create an API key and set `GEMINI_API_KEY` (or `GOOGLE_GENERATIVE_AI_API_KEY`). The key is sent in the `x-goog-api-key` header, never in a URL, response, log or browser bundle. `GEMINI_MODEL` selects the default model; per-user overrides are saved in Settings. Missing keys leave the provider "Not configured"; research then falls back to internal rules and says so.

## Google Trends module

- **Python service** (`python-trends/`): FastAPI + Pydantic, shared-key auth, TTL cache, in-process rate limit, structured JSON logs, no CAPTCHA evasion. Providers: SerpApi (documented commercial API; recommended) and PyTrends (free, experimental). `npm run dev` / `npm start` launch it automatically; `npm run trends:dev` runs it alone.
- **Next.js API** (all require a signed-in session and are rate-limited; the key stays server-side):
  - `POST /api/trends/interest`, `/regions`, `/related-queries`, `/related-topics`, `/suggestions`, `/compare`
  - `GET /api/trends/trending`, `/history`, `/health`, `/export` (CSV)
- **Storage**: interest points reuse `Keyword` + `KeywordTrend` (no duplicate keyword history). New tables: `TrendRegion`, `RelatedQuery`, `RelatedTopic`, `TrendCollection`, all linked to `Keyword` and isolated per `userId` via the owning keyword; `TrendCollection` is scoped directly by `userId`. Unique constraints make collection idempotent.
- **Dashboard**: `/trends` adds keyword/country/date-range/language selection, multi-keyword comparison, interest chart, regional table, top/rising queries and topics, suggestions, trending where supported, stored history with pagination, CSV export and source/timestamp labels.
- **Comparison caveat**: all compared keywords share one normalization within a single request. A score of 50 is half the interest of the strongest keyword in that request — not half the search volume.
- **Unsupported data is never faked**: related topics can legitimately be empty, and PyTrends trending searches are unreliable. With SerpApi, trending is available. In both cases the UI reports provider failures instead of showing placeholder rows.

API responses follow `{ ok, provider, source, cached, collected_at, notice, data }`; failures return `{ ok: false, error, kind }` with a meaningful HTTP status.

## Hybrid AI keyword research

`/research` combines AI suggestion generation with existing Trends, SERP and Google Ads integrations. Two modes, selected per run:

- **Free AI Research** (`free_ai`) — AI suggestions + Google Trends relative interest + live/stored organic SERP + internally estimated SEO difficulty. No paid keyword-volume API is called. Any monthly figure shown is an explicitly labelled Trends-calibration **estimate** with very low confidence.
- **Google Data Research** (`google_data`) — the same evidence plus verified Google Ads search volume, competition, index and top-of-page bid range (when the Ads credentials and account access work).

### Providers and selection

- Providers: **Ollama** (local) and **Google Gemini** (cloud). Modes: `auto` (local first, cloud fallback), `local`, `cloud`, `manual` (explicit provider). Per-user preferences are saved by the new `AiPreference` model; credentials and the Ollama endpoint stay in server environment variables.
- The AI manager (`lib/ai/ai-manager.js`) owns provider selection, health checks, timeouts, one retry for transient errors, JSON extraction + Zod validation, and caching in `ProviderCache`. It never silently switches: every response records the provider, model, whether fallback was used, and each attempt.
- If no provider is reachable, suggestions come from the transparent internal rules engine (`source: "internal_rules"`), not from invented AI output.

### Honesty rules

- AI keywords are generated text, not confirmed searches; provenance is shown per row and stored in `ResearchRun`.
- Google Trends remains a **relative interest index (0–100)**, never converted into monthly search volume. Trend direction and seasonality are calculated locally; the notice states the value kind.
- Google Ads competition/CPC stay separate from the internally estimated organic **SEO difficulty** (0–100, weighted backlink strength 30%, authority 25%, content relevance 20%, SERP competition 15%, exact targeting 10%; missing factors are excluded and the remaining weights re-normalised, with confidence reported).
- Missing volume, CPC, competition, backlinks, authority or rankings are returned as `null`/"Unavailable". Nothing is fabricated.
- Suggested keywords receive difficulty scores only from already-stored SERP data; otherwise they are "Not analyzed".

### Endpoints and storage

- `POST /api/research` runs a research request (authenticated, rate-limited, cached; `force: true` bypasses the cache). `GET /api/research` lists history; `GET /api/research?id=…` returns one saved run.
- `GET /api/ai/status` reports provider health/models/settings (session required; env var names only). `GET`/`PUT /api/ai/settings` reads and saves the per-user AI preference.
- `ResearchRun` stores mode, term, market, language, AI provider/model, fallback flag, data sources and the full result JSON; `AiPreference` stores only mode/provider/model names/fallback.
- The dashboard adds research-mode and AI-provider selectors, result columns, filters (SEO difficulty, intent, trend, Ads competition, research mode) and sorting (lowest difficulty, highest volume, highest CPC, highest trend growth).

## Testing instructions

- `npm test` – all suites: unit tests (pure logic) + database roundtrip tests (run when PostgreSQL is reachable) + API integration tests (run when the dev server is up on :3000, skipped otherwise).
- `npm run test:integration` – database + integration suites only.
- `npm run test:e2e` – HTTP-level end-to-end walk of every page and the main user flows against the running dev server.
- `npm run trends:test` – Python FastAPI suite (no network calls).
- `npm run lint`, `npm run build` – static checks and production build.

## Troubleshooting

- **"Cannot find module './NNN.js'" or sudden 500s after `npm install`/`npm run build`** – the `.next` cache is corrupted (usually a build ran while `next dev` was up). Stop the dev server, `rm -rf .next`, restart.
- **React Client Manifest errors / transient 500s** – restart `next dev` after any `npm install`.
- **`prisma migrate dev` fails with "permission denied to create database"** – grant the role: `ALTER ROLE keywordlab CREATEDB;`.
- **Google Trends 429s** – expected with free PyTrends; the UI shows the honest failure and any cached data. For production reliability set `TRENDS_PROVIDER=serpapi` and `SERP_EXTERNAL_API_KEY`. Never attempt CAPTCHA bypass.
- **“Could not reach the Google Trends service”** – `npm run dev` starts it automatically; check the `[trends]` log lines. If autostart is disabled or the venv is missing, run `npm run trends:setup` then `npm run trends:dev`, confirm `TRENDS_API_URL`/`TRENDS_API_KEY` match in `.env` and `python-trends/.env`, and check `GET /api/trends/health`.
- **Everything shows "no data"** – providers are optional; check `Settings` → credential checklist, then queue refresh jobs from `/database`.

## Security model

- **Authentication**: email + password (scrypt, constant-time verification, with a dummy hash on unknown emails so timing cannot reveal accounts) and an HMAC-signed, `httpOnly`, `SameSite=Lax` session cookie (`kl_session`, 30-day TTL). Tokens carry a `sessionVersion` checked against `User.sessionVersion`, so bumping that column invalidates every outstanding session immediately. `middleware.js` gates the app and API except the guest trial entry points (`/`, `/explorer`, `/api/auth/*`, `/api/keywords`, `/api/metrics`, `/api/competition`); API sub-routes are never public implicitly, and route handlers re-check the session. The first registered account adopts legacy ownerless rows; later accounts never see them.
- **Guest trial**: anonymous visitors may use `/explorer` and save up to 5 keywords per client. Guest rows use a keyed HMAC of the **trusted** client address (`Keyword.guestIpHash`) — never the raw address — and are invisible to accounts and other clients. Forwarded headers (`X-Forwarded-For`, etc.) are ignored unless `TRUST_PROXY=true`, so a client cannot spoof a new address to reset the quota or dodge IP rate limits. Guests cannot "delete all" (which would reset the quota). On sign-up/sign-in, their rows are claimed by the account. Rotating `AUTH_SECRET` resets all guest quotas.
- **Row Level Security**: enabled **and forced** on every application table (migrations `20261113000000_enable_rls` and `20261123150000_trends_rls`). The app connects as the `keywordlab` role, which holds a single full-access policy (`keywordlab_app_access`); any other role gets zero rows. Superusers bypass RLS by PostgreSQL design.
- **Multi-user isolation**: keywords, SERP history, metrics, projects, jobs, collections and Trends rows are scoped by `userId`. Guest keywords are scoped by `guestIpHash` until claimed. Trends child rows inherit isolation through `Keyword.userId`; `TrendCollection` also has its own `userId`.
- **Rate limiting**: every state-changing and provider-facing endpoint is rate limited by caller (client address, or user/guest identity where resolved), so one caller cannot exhaust a bucket for everyone (see `RATE_LIMITS` in `lib/rateLimit.js`); responses are 429 with `Retry-After`. Per-provider request budgets (`lib/providerBudget.js`) also cap outbound calls (Autocomplete 60/min, Trends 30/min, Ads/GSC/external SERP 10/min). The Python service adds its own `TRENDS_RATE_LIMIT_PER_MINUTE` window. `POST /api/dev/rate-limit-reset` only works when `NODE_ENV` is exactly `development` or `test`.
- **Headers**: `next.config.mjs` sets a Content-Security-Policy (no third-party scripts, `frame-ancestors 'none'`), `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, and HSTS in production; `X-Powered-By` is disabled.
- **Safe errors**: every API route responds through `lib/http.js`. Only known user-facing validation messages pass through (400); internal exceptions are replaced with a generic 503 fallback. `lib/trendsService.js` maps upstream failures to safe messages and never echoes the shared key.
- **Secrets**: `.env`, `python-trends/.env` and `.venv` are gitignored; status endpoints require a session and return env var **names** only; no `NEXT_PUBLIC_*` secrets exist. The browser only calls Next.js routes — never FastAPI directly.
- **Destructive operations**: updates/deletes verify existence first and fail with clear messages; database migrations in this repo are additive (no resets or drops of existing data).

## Known limitations

- Authentication is email + password only; Google OAuth and email magic links are not implemented, so the `AUTH_GOOGLE_*` / `AUTH_RESEND_KEY` variables are currently unused.
- Exports cover CSV, JSON and Excel (XLSX); scoped project/collection exports are cut at 1,000 rows after fetching.
- SERP history and domain comparison depend on imported data or a configured external provider; there is deliberately no Google scraping.
- Search Console position history only covers your own verified properties (Google does not expose competitors' data).
- Rate limiting, provider budgets and the Python cache are in-memory per process (reset on restart). Run a single Trends worker, or accept per-worker limits when scaling.
- `npm audit` currently reports advisories in dev/build tooling (Vitest/tinypool, Prisma config packages, PostCSS via Next) whose fixes are semver-major. Re-check after the next framework upgrade; runtime paths here do not evaluate untrusted build input.
- Google has no public official Trends API. PyTrends is unofficial and can break without notice; SerpApi provides a documented commercial path (paid, keyed). Related topics may legitimately be empty in either provider.

## Scripts

- `npm run dev` – start the Next.js dev server on port 3000 **and** the Python Trends service (the `[trends]` lines). Set `TRENDS_AUTOSTART=0` to run Next alone, or use `npm run dev:next`.
- `npm start` – production Next server plus the Trends service (`npm start:next` for Next alone). Requires `npm run build` first.
- `npm run build` / `npm start` – production build and server.
- `npm test` – all Vitest suites (unit + database + API integration; database/integration tests skip automatically when their dependencies are down).
- `npm run test:integration` – database + API integration suites only.
- `npm run test:e2e` – HTTP-level end-to-end walk (requires `npm run dev` running).
- `npm run lint` – ESLint (`next/core-web-vitals` rules, flat config).
- `npm run trends:setup` / `trends:dev` / `trends:test` – Python Trends venv, standalone service and tests. The venv is started automatically by `npm run dev` / `npm start` when present.
- `TRENDS_PROVIDER=serpapi` in `python-trends/.env` – use the documented SerpApi Google Trends endpoint; it reuses `SERP_EXTERNAL_ENDPOINT` / `SERP_EXTERNAL_API_KEY` from the root env.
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
- `trendsInterest` – free Google Trends interest (0–100 relative index) as an explicitly labelled third-party estimate, never search volume; stops politely on rate limits or an exhausted request budget.

`lib/metrics.js` persists everything in `KeywordMetric` (per metric kind, with `verified`/`third_party` source attribution and `capturedAt` freshness), enforces per-provider TTLs (Ads 7 days, Trends 24 h), 300 ms request spacing, 50-term batches, and case-insensitive normalization. Metric history is append-only: every refresh adds a capture, and internal intent/opportunity/difficulty, Ads/Trends and Search Console rows are never rewritten. `GET /api/metrics/status` reports the credential checklist (env vars only, never their values); `POST /api/metrics` returns per-term summaries where unavailable metrics are honestly `null`.

## SEO intelligence engine (Week 4)

All intelligence is internally calculated and labelled `internal` in `KeywordMetric`:

- **Search intent** (`lib/intelligence/intent.js`) – transparent, rules-based classification into informational / navigational / commercial investigation / transactional, with confidence and the exact matched rules returned and persisted.
- **Keyword difficulty** (`lib/intelligence/difficulty.js`) – estimated organic SEO competition score (0–100, bands Very Easy → Very Hard). Weighted factors: backlink strength 30%, domain/page authority 25%, content relevance 20%, SERP competition 15%, exact keyword targeting 10%. Missing factors are excluded and remaining weights are re-normalised; confidence (`high`/`medium`/`low`) reports how much real provider data was available. Backlink/authority values are never invented, and the score is explicitly labelled an estimate, not a Google metric. The main module (`lib/competition.js`) also returns the separate, verified Google Ads competition level/index/bids. `POST /api/competition` analyses saved keywords (max 25, guests scoped to their own saves), reuses SERP snapshots for 6 hours, and persists each run as an append-only `difficulty_score` metric.
- **Opportunity score** (`lib/intelligence/opportunity.js`) – configurable weighted blend (default volume 0.5, competition 0.3, intent 0.2) of log-scaled real search volume, inverted competition index/level, and intent class. Requires real volume data; otherwise `insufficient_data`. Every score ships with a plain-language explanation.
- **Clustering** (`lib/intelligence/clustering.js`) – exact, phrase (stemmed token Jaccard ≥ 0.6 plus strict Fuse.js typo matching), topic (dominant shared token), and intent grouping via union–find. Unrelated topics can never chain into one cluster.
- **Long-tail analysis** (`lib/intelligence/longtail.js`) – specificity scoring (token count, modifiers, clear intent) and a `lowerVolume` flag that is only set when real volume data exists.

API: `POST /api/intelligence` (per-keyword analysis, persists intent/opportunity/difficulty as internal metrics) and `POST /api/intelligence/clusters` (four modes over stored keywords). UI: `/difficulty` and `/clustering`.

## SERP and competitor research (Week 5)

SERP snapshots are stored per keyword in `SerpResult` (rank, URL, title, snippet, source, capturedAt). Every import or live lookup creates a new snapshot, so history and change tracking are automatic. Provenance is always labelled via `labelSerpSource` (`lib/sources.js`):

- **Live SERP data** – optional external providers (`lib/providers/serpExternal.js`, `lib/providers/dataForSeo.js`). DataForSEO is used first when configured; otherwise set `SERP_EXTERNAL_ENDPOINT` + `SERP_EXTERNAL_API_KEY` for a SerpAPI-style endpoint. Lookups are rate-limited to one snapshot per keyword per 6 h unless `force=true`. KeywordLab never scrapes Google search results and never bypasses search engine protections.
- **Google Search Console** (`lib/providers/googleSearchConsole.js`) – official webmasters API with OAuth2: keyword discovery (queries/impressions/clicks/position, last 28 days, stored as verified `gsc_*` metrics) and daily position history for a query (stored as `KeywordTrend` rows). Works only for properties verified with Google; missing env vars: `GSC_CLIENT_ID`, `GSC_CLIENT_SECRET`, `GSC_REFRESH_TOKEN`, `GSC_SITE_URL`.
- **User-supplied URLs** – paste ranking URLs (one per line, optional `1. <url> | Title` format) into the SERP Explorer; max 50 rows per snapshot, invalid lines are skipped and reported.
- **Historical cached data** – any snapshot older than the newest one is labelled historical.

Orchestrator `lib/serp.js`: import parsing/validation, snapshot storage, snapshot diffing (`added` / `removed` / `moved` between the two newest snapshots), domain aggregation across all stored snapshots, and internal top-page analysis (rank 1–3: title/URL keyword coverage, title length). API: `POST /api/serp` (lookup), `POST /api/serp/import`, `GET /api/serp/history` (snapshots + changes), `POST /api/serp/analyze`, `GET /api/serp/status`, `GET /api/competitors` (domain comparison), `POST /api/competitors/gsc` (keyword discovery and position history). UI: `/serp` (status cards, lookup, import, history with change summary, top-page analysis) and `/competitors` (domain table, Search Console discovery, position history).

## Trends and keyword database (Week 6)

A reusable personal keyword intelligence database (`lib/database.js`, `lib/trends.js`, `lib/jobs.js`, `lib/cache.js`):

- **Keyword database** – `/database` lists stored keywords with search/market filters (case-insensitive `contains`), volume/competition/interest summaries, collection and project membership, SERP snapshot counts, and trend-point counts. Keyword detail shows the full metric history (every `KeywordMetric` row with source + capturedAt), research/search history per term, and stored trend series. Country comparison (`GET /api/database?compare=term`) shows the same term across stored markets.
- **Monthly metrics history** – Google Ads monthly volume history is persisted into `KeywordTrend` (`google_ads`, one row per month) alongside Trends interest series (`google_trends`) and Search Console positions (`gsc`). Saving a keyword in Explorer triggers a background metrics refresh automatically; the list reloads to show values when a provider returns data.
- **Trend visualization** – `/trends` renders per-source Recharts line charts only from stored `KeywordTrend` rows; Trends interest is always labelled a relative 0–100 index, never search volume. Refreshes go through the provider cache.
- **Collections** – named keyword collections (`KeywordCollection` + `CollectionKeyword`): create, add/remove selected keywords, view contents, delete.
- **Data freshness** – computed locally per metric kind against the same provider TTLs used to avoid repeat requests; UI chips show fresh / stale / no data. Nothing is refreshed silently.
- **API result caching** – generic `ProviderCache` table (`lib/cache.js`): deterministic keys, TTL-based expiry, cache hits logged as `cached` in `ApiUsage`; Trends refreshes within 12 h never re-hit Google. Expired rows can be purged.
- **Background research jobs** – `metrics_refresh` / `trends_refresh` jobs queue in `KeywordResearchJob` and are processed sequentially in-process with 300 ms spacing (no daemon, no scraping); failures keep their honest error message.
- **Indexes** – migration `week6_keyword_database` adds `KeywordMetric(keywordId, metricKind)`, `KeywordMetric(source, capturedAt)`, `SerpResult(keywordId, capturedAt)`, `KeywordTrend(keywordId, period)`, `KeywordResearchJob(status, createdAt)` + `(query)`, `Keyword(apiUpdated)` and collection join indexes for efficient queries.

## Phase 2 — personal research workflow

A Phase 2 hardening pass (`docs/PHASE2_AUDIT.md` records the audit and plan) improved the core research loop without changing the honest-metrics model:

- **Multi-seed bulk discovery** – `/suggestions` accepts up to 10 seeds (one per line or comma-separated). Providers run per seed with the same spacing/caching; results merge across seeds with cross-seed dedup (`lib/discovery.js` `parseSeeds`, `runBulkDiscovery`). Each suggestion lists the seeds that produced it, and provider chips summarize per-seed outcomes ("3 ok · 1 failed"). A failing seed or provider never blocks the others.
- **CSV, JSON and Excel export** – `GET /api/export?scope=database|collection|project&format=csv|json|xlsx` (`lib/export.js`, paginated up to 1000 rows) plus a real `/reports` page. The XLSX workbook contains a frozen-header data sheet plus an "About" sheet explaining empty cells and estimate columns. Exported cells hold only stored data: empty cells mean the metric was never captured; `volume_source`, `volume_freshness`, `notes` and `tags` travel with every row. Nothing is estimated during export.
- **Saved keywords** – `/saved` lists `ProjectKeyword` rows with `saved: true` across projects, with select-all/bulk "remove from project" (the stored keyword and its history are kept), plus per-keyword research notes and normalized tags with a tag filter. Backed by `GET/PATCH/DELETE /api/saved`.
- **Keyword removal** – `DELETE /api/keywords` removes stored keywords in bulk (metrics/SERP/trend history cascade by schema design). `/explorer` now has row selection, a client-side filter box, sortable columns, and bulk remove.
- **Bug fixed during the audit** – `summaryForRows` previously returned competition/index/bid fields as raw `{value, source}` objects; it now unwraps plain values (and adds bid fields), so tables and exports show real values instead of `[object Object]`.

## Search volume estimation model (Phase 2)

When no verified volume exists but Google Trends interest is stored, `lib/estimate.js` produces a clearly-labelled estimate instead of "unavailable":

- **Methodology (fixed and documented):** the freshest stored Trends interest index (0–100, a *relative* popularity rank — never volume) is mapped through a fixed calibration to one of eight wide, overlapping monthly-search bands (e.g. interest 30 → 500–5,000/month). Relative interest cannot pin down absolute volume, so bands are deliberately wide.
- **Confidence is always `very_low`** and every estimate says so wherever it appears (`/database` list + detail card, `/explorer` chips, opportunity explanations, export column). Verified volume always takes precedence and hides the estimate.
- **Provenance travels with the estimate:** inputs (the exact interest row used, with source + `capturedAt` + staleness), the methodology sentence, and the estimation timestamp are returned by the API, rendered in the keyword detail, and persisted as an internal `volume_estimate` metric by the intelligence engine (raw payload keeps range, inputs, methodology).
- **Zero interest or no data → "Search volume unavailable."** The model refuses to guess.
- **Opportunity engine** accepts estimated demand: without verified volume it scores from the band midpoint, returns `state: "estimated"` with `estimateSource: google_trends_calibration`, and its explanation explicitly says the points come from an estimate, "not verified volume".
