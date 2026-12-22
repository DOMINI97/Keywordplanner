# CHANGELOG

## Hybrid AI keyword research (2026-12-14)

### Added
- **Provider-independent AI layer**: `lib/ai/ai-manager.js` owns selection, health checks, timeouts, one transient retry, JSON extraction + Zod validation, caching and provenance. Providers are `lib/ai/providers/ollama.js` (local) and `lib/ai/providers/gemini.js` (cloud, key sent in `x-goog-api-key`). Modes: `auto` (local first), `local`, `cloud`, `manual`; automatic fallback is optional and always recorded.
- **Prompts and schemas** for keyword generation, search intent, clustering and content analysis (`lib/ai/prompts/*`). Sanitizers drop duplicates, the seed, unsupported labels and anything outside the supplied term set.
- **Research engine** (`lib/keyword-research/*`): trend direction/seasonality, SEO competition wrapper over the existing difficulty model, Free AI Research (Trends + SERP, no paid volume API), Google Data Research (adds verified Google Ads metrics), and an orchestrator that returns per-row provenance.
- **Endpoints**: `POST/GET /api/research` (run/history, authenticated + rate-limited + 6 h cache with force bypass), `GET /api/ai/status` (provider health), `GET/PUT /api/ai/settings` (per-user preference).
- **Dashboard** at `/research`: modes, AI provider selector, stat cards, provider status chips, filters (SEO difficulty, intent, trend, Ads competition, research mode), sorting (lowest difficulty, highest volume, highest CPC, highest trend growth), clusters, Trends related queries, AI content read and a provenance panel. New **AI providers** card in `/settings`.
- **Database** (migration `20261214150000_hybrid_ai_research`): `AiPreference` (per-user settings) and `ResearchRun` (mode, term, provider/model, fallback flag, data sources, result JSON), with indexes, user FKs and the same RLS policy as existing tables. Additive only.
- **Honesty rules enforced**: relative Trends interest is never presented as volume; Free mode volume is a labelled very-low-confidence estimate or `null`; Ads competition stays separate from the internal SEO difficulty estimate; missing backlinks/authority/CPC/rankings are never invented.
- Ollama and Gemini provider budgets, `research` and `ai_settings` rate-limit buckets, `.env.example`/README/DEVELOPMENT_STATUS documentation, and 26 new unit tests (`tests/ai.test.js`, `tests/research.test.js`).

### Fixed
- Local Ollama thinking models (e.g. `qwen3:4b`) now have reasoning disabled by default for structured JSON tasks (`OLLAMA_THINK=false`), detected through `/api/show` capabilities and cached per model. Without this, Qwen3 spent over the 60 s request timeout reasoning and every local AI run fell back to internal rules. Live run with `best coffee grinder for espresso` completed in ~50 s (background API) / ~23 s (UI) with AI-generated keywords, intents and clusters recorded against `ollama` / `qwen3:4b`. Six new tests in `tests/ollama.test.js`.

### Verified
- Full suite: **264 tests passed** (24 files, including 24 integration tests), ESLint clean, production build succeeds. Migration applied and Prisma client regenerated.

## Provider fixes after the first live metrics run (2026-12-11)

### Fixed
- Google Ads now calls the supported **v26** REST route (`POST /v26/customers/{id}:generateKeywordHistoricalMetrics`) with the v26 request body (`keywords[]`, `keywordPlanNetwork: "GOOGLE_SEARCH"`, no `pageSize`). The previous v19 `/keywordPlanIdeas:` route was answered by Google with an HTML `404`.
- Google Ads permission failures are reported with actionable messages, including `DEVELOPER_TOKEN_NOT_APPROVED` (explorer access, apply for Basic/Standard) and `USER_PERMISSION_DENIED` (check `GOOGLE_ADS_CUSTOMER_ID` / `GOOGLE_ADS_LOGIN_CUSTOMER_ID`).
- DataForSEO HTTP `402 Payment Required` is surfaced as a balance problem with guidance instead of the bare provider message, in metrics, SERP and provider status.
- Explorer's Source column now shows `Estimated (Trends calibration)` when the displayed volume is only the Trends-derived estimate, instead of the ambiguous `Third-party` badge (which came from the interest metric).

### Verified live
- Google Ads now reaches the API instead of returning an HTML 404. Remaining blocker is account access: the Cloud project has explorer-only developer access, and the configured `GOOGLE_ADS_LOGIN_CUSTOMER_ID` does not manage the accessible customer.
- DataForSEO returns `402 Payment Required` because the account balance is **negative** (`-0.03308`) after the earlier paid test calls; top up at https://app.dataforseo.com/billing to resume live data.

## DataForSEO integration (2026-12-09)

### Added
- Optional DataForSEO provider (`lib/providers/dataForSeo.js`) with HTTP Basic auth from `DATAFORSEO_LOGIN` / `DATAFORSEO_PASSWORD`, or a combined/Base64 `DATAFORSEO_API_KEY`. No separate auth call is made.
- Live Google organic SERPs via `/v3/serp/google/organic/live/advanced`, preferred over the generic external SERP endpoint when configured; snapshots are labelled `dataforseo`. Requests enable `resolve_goto_urls` so Google's encrypted `/goto` redirects are replaced by real destination URLs (this adds latency, so SERP calls use a longer timeout and remain cached for 6 h).
- Third-party keyword data via `/v3/keywords_data/google_ads/search_volume/live` (search volume, competition level/index, CPC and top-of-page bids, monthly history) and Labs keyword difficulty via `/v3/dataforseo_labs/google/bulk_keyword_difficulty/live`.
- Per-provider budgets for DataForSEO SERP, keyword and Labs requests, plus provider status in `/api/metrics/status`, the SERP status payload and the settings UI.
- DataForSEO keyword difficulty is stored as a separate third-party metric and shown next to — never mixed into — the internally estimated organic SEO difficulty.
- Unit tests for credential parsing, location mapping, response parsing and error messages; `.env.example` and README documentation.

### Verified live (2026-12-10)
- DataForSEO authentication succeeds after replacing the credentials with the API login/password from the API Access page.
- SERP lookup returned 9 organic results with real destination URLs (no `google.com/goto` links), keyword data returned volume/competition/CPC/monthly history, and Labs returned keyword difficulty 28 for `best serp api`.
- `resolve_goto_urls` took about 88 seconds in the live test, confirming the need for the extended SERP timeout.

### Notes
- DataForSEO metrics stay `third_party`; Google Ads competition remains the separate verified paid-search metric. Missing credentials keep the app on its previous behaviour.

## Auto-start the Trends service (2026-12-07)

### Changed
- `npm run dev` and `npm start` now launch the app and the local `python-trends` FastAPI service together through `scripts/app.mjs`, then shut both down on exit. `npm run dev:next` / `npm run start:next` keep the old Next-only behaviour.
- If the service is already healthy on `127.0.0.1:8001` it is reused; if the virtualenv is missing it is skipped with a hint to run `npm run trends:setup`. The app always starts even when Trends cannot.
- Added `TRENDS_AUTOSTART` (default on; set `0` to disable) to `.env.example`.
- The Trends page and the unreachable-health message now point to the automatic startup instead of asking the user to run a second terminal.

### Verified
- `npm run dev` started uvicorn (`/health` → 200) and Next.js together; stopping the launcher freed both ports 3000 and 8001.

## Security hardening audit (2026-12-07)

### Fixed
- **Guest identity spoofing (high)**: `lib/clientIp.js` no longer trusts `X-Forwarded-For`/`X-Real-IP` unless `TRUST_PROXY=true`. Previously any anonymous client could rotate the header to get a fresh 5-keyword guest quota and bypass IP rate limits; verified live that two different forwarded addresses now map to the same guest hash and share one quota.
- **Global rate-limit buckets (medium)**: login, register, discovery, competition, SERP, jobs, export, database, collections, projects, trends, intelligence, competitors and history endpoints now key their buckets by caller instead of one process-wide counter, so a single caller can no longer lock everyone out or exhaust shared budgets.
- **Session revocation (medium)**: added `User.sessionVersion` (migration `20261207130000_session_version`); session tokens embed it and `getSessionUser` rejects stale versions. Logout still clears the cookie, and a version bump now invalidates stolen tokens.
- **Guest quota reset (medium)**: guests can no longer `DELETE /api/keywords { all: true }`, which previously reset the trial counter (and the paid refresh work that follows each save) indefinitely.
- **Account enumeration (medium)**: registration returns a generic duplicate message, and login runs a dummy scrypt hash for unknown emails so response timing does not reveal registered addresses.
- **Public sub-routes (low)**: middleware now matches API entry points exactly, so `/api/metrics` no longer makes `/api/metrics/status` public; that endpoint also requires a session.
- **Dev endpoint (low)**: `POST /api/dev/rate-limit-reset` only runs when `NODE_ENV` is exactly `development` or `test` (an unset value is denied).
- **Headers (low)**: added CSP, `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, production HSTS, and disabled `X-Powered-By`.

### Notes
- New `TRUST_PROXY` option (documented in `.env.example`): leave unset for direct/local access; set `true` only behind a trusted proxy. Integration tests that simulate distinct guests run the server with `TRUST_PROXY=true`.
- `npm audit` reports 24 advisories (3 critical, 5 high), almost entirely in dev/build tooling (Vitest/tinypool, Prisma's config chain, PostCSS via Next). Fixes are semver-major (Next 16, Prisma 7, Vitest 5) and were not forced as part of this audit.

### Verified
- `npm test`: **225 passing** (22 files); ESLint clean; production build succeeds.
- Live probes: spoofed `X-Forwarded-For` shares one guest quota; security headers and HSTS present in production; `X-Powered-By` absent; `/api/metrics/status` 401 unauthenticated; dev reset 404 in production and 200 in development.

## Responsive table cards (2026-12-05)

### Changed
- Every shared table now keeps its existing desktop layout at `lg` (1024px+) and switches to one card per row below that breakpoint. This covers Explorer, Saved, Database, Difficulty, Trends (regions/history/comparison/related), SERP, Suggestions, and Competitors.
- New reusable `components/TableCards.js`: renders the first labelled column as the card heading, remaining columns as label/value pairs (single column on phones, two on larger tablets), and unlabelled control columns (row checkbox, edit action) in the card's top-right corner. Long values and URLs wrap instead of causing horizontal scrolling.
- `components/DataTable.js` adds a mobile **Sort by** control mirroring the desktop sortable headers; filtering, selection, pagination, and all row actions continue to use the same data and handlers.
- Cards use the existing slate/midnight palette, rounded borders, subtle shadow, uppercase field labels, and clear value hierarchy with no new dependencies or visual redesign.

### Verified
- `npm test`: **222 passing** (22 files, including 3 responsive-table structure checks); ESLint clean.
- Browser at 729px: Explorer, Database, and Difficulty rendered cards with labels/values and no desktop table; mobile sorting re-ordered cards; no console errors.

## SEO difficulty and Google Ads competition (2026-12-05)

### Added
- **Estimated SEO competition score (0–100)** in `lib/intelligence/difficulty.js`, built only from stored top-10 organic SERP results. Weighted factors: backlink strength 30%, domain/page authority 25%, content relevance 20%, SERP competition 15%, exact keyword targeting 10%. Factors without real provider data are dropped and the remaining weights re-normalised; the result carries `confidence` (`high`/`medium`/`low`), used/missing signals, factor breakdown, and the honest note that it is an estimate, not a Google metric. Bands: 0–20 Very Easy, 21–40 Easy, 41–60 Medium, 61–80 Hard, 81–100 Very Hard.
- **Separate Google Ads competition** in `lib/competition.js`: reuses existing stored `KeywordMetric` rows for the verified LOW/MEDIUM/HIGH competition level, competition index, monthly searches and low/high top-of-page bids. It is never merged with the SEO score.
- `POST /api/competition` analyses up to 25 saved keywords per market/language, reuses SERP snapshots for 6 hours (`LOOKUP_MIN_INTERVAL_HOURS`), falls back to the last snapshot on provider errors, persists every run as an append-only `difficulty_score` internal metric, and respects guest keyword scoping. Saves also schedule a background competition analysis via `after()`.
- Explorer now has **SEO difficulty (est.)** and **Google Ads competition** columns with score bars, level pills and confidence text, sortable headers, SEO/Ads level filters, an "unavailable" Ads filter, and a **Low SEO / high Ads competition** opportunity filter.
- `summarizeSeoDifficulty` rehydrates the newest stored score in the Explorer and keyword database responses.

### Notes
- No schema migration was required: existing `SerpResult` snapshots and append-only `KeywordMetric` rows store the score, confidence, signals and timestamps.
- No new credentials or dependencies. Google Ads competition stays unavailable (honest `—`) while its refresh token is expired; the SEO score still works from SerpAPI results.

### Verified
- `npm test`: **219 passing** (21 files, including 11 competition unit tests and 1 competition API validation test); ESLint clean.
- Browser: guest saved `best running shoes`, background + manual analysis produced **Medium 57 / low confidence** from live SerpAPI data, Ads competition stayed unavailable due to the revoked token, filters hid/showed the row correctly, and the test keyword was removed afterwards.

## Guest trial, automatic metrics progress, and UI clarity (2026-12-04)

### Added
- **Guest trial**: anonymous visitors can open `/explorer` and save up to **5 keywords per IP** without an account. Guest rows are scoped by a keyed HMAC of the client IP (`lib/guest.js`), never the raw address, and are isolated from every account and from other IPs.
- After the fifth keyword, saves return `403 guest_limit_reached`; the Explorer shows a sign-up wall with a **Create free account** CTA. The header and sidebar switch to guest mode with a remaining-keyword counter.
- Guest tallies are stored on `Keyword.guestIpHash` with a new additive migration (`20261204120000_guest_keyword_trial`). On sign-up or sign-in, guest keywords from that IP are claimed by the account (`claimGuestKeywords`), merging duplicates instead of losing research.
- Saving a keyword now shows a **ProgressNotice** panel with a spinner, status text, and an indeterminate animated bar while the background metrics refresh runs. The table polls until values arrive; after ~45 s it stops honestly and says metrics are still being collected.
- Manual **Fetch metrics for this page** uses the same progress panel and reports per-batch progress.
- Shared `ProgressNotice` component and reduced-motion-safe `progress-indeterminate` animation.

### Security
- `middleware.js` exposes only `/`, `/explorer`, `/api/auth/*`, `/api/keywords` and `/api/metrics` to guests; every other page and API still requires a session. Route handlers re-check identity.
- Guests can only fetch metrics for keywords they have already saved (`createMissing: false`), so `/api/metrics` cannot create extra guest rows or bypass the quota.

### Verified
- `npm test`: **207 passing** (20 files, including new guest-quota and guest-claim database tests plus an anonymous API integration test); ESLint clean; production build compiles.
- Browser: guest save showed the progress panel and decremented the quota from 5 → 4; provider failure ended with the honest “still being collected” message; sign-up at `/login?mode=register` claimed the saved keyword into the new account; test account and keyword were removed afterwards.

## UI clarity pass (2026-12-03)

### Changed
- Sidebar navigation is grouped into **Research / Analyse / Library / Workspace** with icons, an active-page highlight, a mobile drawer and a sticky header. New users no longer face one flat list of thirteen links.
- Google Trends page restructured into **Step 1 · Search → Step 2 · Review**, with results split into **Overview / Regions / Related / Ideas / History** tabs instead of ten stacked panels. Added a three-step onboarding card, an inline data-source status badge, explicit empty states per tab, and a collapsible keyword-comparison field.
- Overview now starts with three quick-start actions (Find keywords, Explore trends, Review your library) and shows the current module name in the header.
- Shared `PageHeader` supports an eyebrow and actions; `Card` supports a description and header actions. Titles and spacing are more consistent across modules.
- Landing-page privacy copy now correctly describes per-account isolation instead of claiming there are no accounts.

### Verified
- `npm test`: 204 passing; ESLint clean; production build compiles.
- Browser check: grouped navigation renders with the correct active item, Overview quick-start cards load, and the Trends search → tabs flow collects live data with no console errors.

## Google Trends reliability — SerpApi provider (2026-12-02)

### Added
- `SerpApiProvider` in `python-trends/app/providers/serpapi_provider.py`: a documented, commercial Google Trends path (`engine=google_trends`) with interest, regions, related queries/topics, Trending Now and Google Autocomplete. Bounded retries/backoff, explicit `not_configured` / `rate_limited` / `timeout` / `provider_error` mapping, no CAPTCHA evasion, and no invented rows.
- `TRENDS_PROVIDER=serpapi` factory support, `SERP_EXTERNAL_ENDPOINT` / `SERP_EXTERNAL_API_KEY` reuse (one key for the Next.js SERP provider and the Trends service), `TRENDS_SERPAPI_TIMEOUT`, health fields `serpapi_configured`, and a `serpapi` source label/notice.
- 4 Python provider tests (payload parsing, region request shape, auth failure, empty results, factory/health) — Python suite is now 21 tests.
- `.env.example` placeholders and README/`python-trends/README.md` documentation for both providers.

### Fixed
- Region requests no longer send `region=COUNTRY` to SerpApi: it rejects that combination; omitting it returns the same `US-WY`-style subregions PyTrends reports.
- Next.js Trends service timeout raised to 75 s (SerpApi related-topic calls can take 30–60 s).
- Related/suggestion/trending list keys are unique (duplicate topic labels no longer trigger React key warnings); trending is capped at 50 rendered rows.
- Recharts tooltips now use a theme-neutral dark surface, so they stay readable in dark mode.

## Automatic metrics on keyword save (2026-12-02)

### Added
- Saving a keyword from Explorer now schedules a real metrics refresh with Next.js `after()`, so the response returns immediately and Ads + Trends run in the background. The Explorer message changes to “Metrics are being fetched automatically” and the list reloads at 6 s, 15 s and 30 s to show the new values.
- `lib/metricsAuto.js` encapsulates the background refresh; provider failures are logged and never fail the save. Values still appear only when a configured provider returns them.

### Fixed
- Metrics now fetch Trends interest through the configured Trends service first (`lib/providers/trendsInterestForMetrics.js`), so SerpApi supplies it when `TRENDS_PROVIDER=serpapi`. The free scraper remains a fallback. Live save of a real term stored `interest_index: 52.4` automatically after ~20 s.
- Google Ads OAuth errors now explain the cause (`invalid_grant` → re-authorise; `invalid_client` → mismatched client) instead of a bare "token HTTP 400".
- Added `npm run ads:auth` (`scripts/google-ads-auth.mjs`): a one-command local OAuth flow that exchanges a fresh code for a refresh token and writes it to `.env`.

### Note
- Google Ads still requires re-authorisation: the current refresh token returns `invalid_grant` (expired/revoked — commonly caused by a Testing-mode consent screen). Run `npm run ads:auth` after adding `http://127.0.0.1:53682/oauth2callback` to the OAuth client's redirect URIs. Until then Ads volume stays unavailable; Trends interest now succeeds.

### Verified
- Live via `/trends` with `TRENDS_PROVIDER=serpapi`: interest (53 points), 51 regions, 25 top + 12 rising queries, 24 top + 9 rising topics, 15 suggestions, 477 trending searches. Values persisted with `source: "serpapi"`; console clean.
- `npm test`: 204 passing (20 files); integration suite 22/22. Python: 21 passing. ESLint clean. Production build compiles.
- Save response returned HTTP 201 in 24 ms with `metricsScheduled: true`; the background run then logged `google_ads 400` (OAuth `invalid_grant`) and `google_trends 429` instead of storing fake metrics.

## Google Trends research module (Phases 0–7)

### Added
- `python-trends/`: FastAPI service with shared-key auth, Pydantic validation, TTL cache, sliding-window rate limit, structured JSON logging, and PyTrends (experimental) / official-endpoint providers. Endpoints: health, interest, compare, regions, related queries, related topics, suggestions, trending.
- Next.js proxy routes: `POST /api/trends/{interest,regions,related-queries,related-topics,suggestions,compare}`, `GET /api/trends/{trending,history,health,export}`. All require the existing session, are rate-limited, keep credentials server-side, and validate markets/timeframes/keywords.
- Prisma models `TrendRegion`, `RelatedQuery`, `RelatedTopic`, `TrendCollection` (interest reuses `Keyword` + `KeywordTrend`). Additive migrations `20261123140000_trends_module` and `20261123150000_trends_rls`; every table keeps RLS enabled + forced.
- Trends dashboard at `/trends`: country/date-range/language selectors, multi-keyword comparison, interest chart, regional table, top/rising queries and topics, suggestions, trending where supported, stored history with pagination, CSV export, and source/timestamp labels.
- `npm run trends:setup|dev|test` scripts, `python-trends/README.md` with API and deployment docs, `.env.example` placeholders for `TRENDS_API_URL` / `TRENDS_API_KEY`.
- 15 Next.js tests (`tests/trends.test.js`), 4 Trends integration checks, and 17 Python tests. All provider calls are mocked in tests.

### Fixed
- PyTrends 4.9.2 requires `urllib3<2` (`method_whitelist`); pinned `urllib3==1.26.20`.
- PyTrends `related_topics()` raises `IndexError` on empty buckets; replaced with a safe parser that returns empty lists.
- Provider errors are now concise and never echo request URLs; Google 429/verification responses are reported as `rate_limited`/`blocked` without CAPTCHA evasion.

### Tests
- `npm test`: 204 passing (20 files). Python: 17 passing. ESLint clean. Migrations applied without reset; production build compiles.

## Phase 2 follow-up 3 — API error masking sweep

### Fixed
- Every API route now returns errors through `lib/http.js`; no handler returns a raw `error.message`. Prisma failures, connection errors (e.g. `ECONNREFUSED`) and other unexpected exceptions are replaced by the route's generic fallback with status 503.
- `safeErrorMessage` now masks **everything** that is not a known user-facing validation message, instead of relying only on Prisma/stack-text patterns. This also covers bulk-save per-item errors in `POST /api/discovery/save`.
- Validation prefixes now include `Project` and `Fetch`, so project-name and metrics-limit messages still return clear 400 responses.
- Previously leaking routes fixed: discovery, keyword save/delete, metrics, intelligence, project create, saved delete, export, SERP lookup/import/analyze, trends refresh, job processing, Search Console, and bulk save.

### Tests
- New `tests/apiErrors.test.js`: 22 cases exercising the actual route handlers with mocked data layers — each formerly leaking route must mask a Prisma failure as its 503 fallback, unknown internal errors must not appear, validation messages must stay 400, and bulk-save item errors must be masked individually.
- 177 passing with the dev server up (155 before this sweep), e2e 35/35, lint clean, production build compiles.

## Phase 2 follow-up 2 — honest metrics and provider budgets

### Added
- Per-provider request budgets (`lib/providerBudget.js`): sliding-window caps on actual outbound calls — Autocomplete 60/min, Trends 30/min, Ads / Search Console / external SERP 10/min — enforced inside every provider adapter so routes, background jobs and helpers share one budget. Denials return honest retry messages and partial results instead of hammering providers.
- Unit tests for budgets, an append-only DB test for internal metrics, and an honesty test for the metrics notice.

### Fixed
- `METRICS_NOTICE` falsely claimed KeywordLab never generates search-volume estimates. It now describes the documented, very-low-confidence Trends-calibration estimate and states it is never presented as verified volume.
- Internal metrics (intent, opportunity, difficulty, volume estimate) are now append-only; each analysis run adds a capture instead of deleting the previous rows.
- Search Console `gsc_*` metrics are now append-only across discovery runs instead of being deleted and rewritten.

### Changed
- `POST /api/dev/rate-limit-reset` clears provider budgets as well as route rate-limit windows.

### Tests
- 155 passing with the dev server up (138 pass + 17 integration checks skip with it down), e2e 35/35, lint clean, production build compiles.

## Phase 2 follow-up — notes, tagging, workflow repair, brand palette

### Added
- Research notes and keyword tagging on saved keywords: `ProjectKeyword.tags` (normalized `String[]` + GIN index), `PATCH /api/saved`, notes/tags editor on `/saved`, tag filter + chips, and notes/tags surfaced in keyword detail and project exports.
- Unit tests for note/tag normalization (`tests/projects.test.js`), DB roundtrip tests for project-link metadata, and an integration test for `PATCH /api/saved`.
- XLSX export (`format=xlsx`) via `exceljs`: frozen-header "Keywords" sheet plus an "About" sheet documenting empty cells, estimate provenance, and notes/tags scope. CSV and JSON stay available.
- Font Awesome 7.3.1 via CDN with a shared `components/Icon.js` wrapper; removed `lucide-react`.
- Brand palette: Midnight Black `#090A10` (default theme), Electric Blue `#2F6BFF` (primary), Sunset Orange `#FF7A1A` (premium accent).

### Fixed
- Suggestions UI could not run discovery: it posted `seeds` as a textarea string while the API accepted arrays only. The route now accepts string, array, or legacy `seed`; a regression test and e2e check use the exact UI payload.
- E2E cleanup now sends the correct `{ ids: [...] }` delete shape and asserts the keyword was actually removed instead of a hardcoded pass.

### Changed
- Export columns now include `notes` and `tags` (project scope); formats are CSV, JSON and XLSX.
- `/saved` selection is keyed by project+keyword so the same term saved in two projects is handled independently.

### Tests
- 147 passing (130 with the dev server down + 17 skipped integration checks), e2e 35/35, lint clean, production build compiles.

## Week 8 — Testing, security, optimization, documentation

### Added
- Database roundtrip tests (`tests/db.test.js`): duplicate prevention, historical metric preservation, collection unique constraint, cascade deletes, pagination.
- API integration tests (`tests/integration.test.js`): health/overview, validation 400s, provider honesty (status endpoints expose env var names, never values), pagination + provenance, 429 rate limiting. Auto-skip when the dev server is down.
- HTTP-level end-to-end walk (`scripts/e2e.mjs`, `npm run test:e2e`): 31 checks across all 13 pages and the main flows (save, dedupe, collections, SERP import/history/analyze, clustering, jobs, validation).
- Rate limiting (`lib/rateLimit.js`) on expensive endpoints: discovery 10/min, metrics 6/min, SERP lookup/import 12/min, intelligence 20/min, GSC 6/min, trends refresh 6/min, jobs run 10/min, database search 60/min, keyword writes 30/min; 429 + `Retry-After` responses.
- Safe error handling (`lib/http.js`): user-facing validation messages pass through as 400; Prisma/internal errors are masked as generic 503 messages so database internals never reach the client.
- Dev-only `POST /api/dev/rate-limit-reset` (disabled in production) so test runs don't wait out rate windows.
- Vitest now loads `.env` (custom loader in `vitest.config.js`, no new dependency) so database tests run against the local PostgreSQL.
- Documentation: installation, environment configuration, database setup, provider setup, testing instructions, troubleshooting, and known limitations in README; `DEVELOPMENT_STATUS.md`; `ROADMAP.md`; `CHANGELOG.md`.
- `/api/keywords` GET now supports `query`, `country`, `language`, `limit`, `offset` (Explorer pagination).

### Changed
- Rate limits wired into `/api/discovery`, `/api/metrics`, `/api/serp*`, `/api/intelligence*`, `/api/competitors/gsc`, `/api/trends` POST, `/api/jobs/run`, `/api/database`, `/api/keywords` POST.
- DB-touching routes return masked errors for unexpected failures (`errorResponse`).

### Tests
- 86 passing (was 72): +5 database roundtrip, +9 API integration; lint clean; production build compiles; e2e walk 31/31.

## Week 6 — Trends and keyword database
- Keyword database (`/database`): search/filters, metric summaries, freshness chips, metric + search history detail, country comparison, collections CRUD.
- Monthly volume history + Trends series persisted into `KeywordTrend`; `/trends` Recharts visualization per source.
- `ProviderCache` generic TTL cache (Trends 12 h); background jobs (`metrics_refresh`, `trends_refresh`) processed in-process with spacing.
- Migration: `KeywordCollection`, `CollectionKeyword`, `ProviderCache` + 9 performance indexes.

## Week 5 — SERP and competitor research
- SERP snapshots per keyword with provenance labels (live / Search Console / user-supplied / historical); import parsing (max 50 rows); snapshot diffing (added/removed/moved); domain comparison; top-page analysis.
- Providers: optional vendor-neutral external SERP adapter; official Search Console API (queries + daily position history).
- `/serp` and `/competitors` pages; 7 new API routes.

## Week 4 — SEO intelligence engine
- Intent classifier (transparent rules), SERP-based difficulty (insufficient-data/limited/full), configurable opportunity score, 4-mode clustering (union-find + Fuse.js), long-tail analysis; `/difficulty` and `/clustering` pages.

## Week 3 — Keyword metrics and data integration
- Google Ads historical metrics provider (OAuth2, verified constants), Trends interest fallback, credential checklist, per-provider TTLs, Explorer metrics columns.

## Week 2 — Keyword discovery engine
- Autocomplete/Trends/local providers, orchestrator with dedupe + 24 h suggestion cache, `/suggestions` UI, bulk save.

## Week 1 — Foundation
- Next.js 15 + Prisma skeleton, UI primitives, app shell, projects/keywords/overview, initial migrations.
