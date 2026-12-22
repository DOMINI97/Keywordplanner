# DEVELOPMENT_STATUS

Last updated: Security hardening audit (2026-12-07).

## Project

**KeywordLab** — local-first, zero-cost keyword research platform at `/Users/domini/Desktop/Wordy/Keyword-Planner`.
Stack: Next.js 15 App Router + React 19 (JavaScript/JSX only), Tailwind, Prisma 6 + PostgreSQL, Vitest, Recharts, Fuse.js.
Budget: PKR 0 spent. No paid services configured.

## Milestone status

| Milestone | Status | Commit |
|---|---|---|
| Week 1 – Foundation (UI, models, projects, Explorer) | ✅ Complete | `3c705d8` |
| Week 2 – Keyword discovery engine | ✅ Complete | `2609418` |
| Week 3 – Keyword metrics and data integration | ✅ Complete | `1ac7abb` |
| Week 4 – SEO intelligence engine | ✅ Complete | `0719d59` |
| Week 5 – SERP and competitor research | ✅ Complete | `226f127` |
| Week 6 – Trends and keyword database | ✅ Complete | `4394ece` |
| Week 7 – Saved keywords, reports, exports | ✅ Complete | `/saved` bulk remove + notes/tags, `/reports` CSV/JSON/XLSX export |
| Week 8 – Testing, security, optimization, documentation | ✅ Complete | (this milestone) |

## Current state

- **DataForSEO (2026-12-10)**: optional `DATAFORSEO_LOGIN`/`DATAFORSEO_PASSWORD` (or combined/Base64 `DATAFORSEO_API_KEY`) adds live Google organic SERPs, third-party search volume/competition/CPC/monthly history and Labs keyword difficulty. Live-verified after valid credentials: SERP returned real destination URLs (via `resolve_goto_urls`), keyword data returned volume/competition/CPC/history, and Labs returned keyword difficulty. DataForSEO is preferred for live SERPs when configured, and its difficulty is displayed separately from the internal SEO estimate. SERP resolution adds latency (~88s in the live test), so lookups use a 120s timeout and remain cached. Provider budgets and honest failure/caching behaviour are wired in; no database migration was needed. As of 2026-12-11 the account balance is negative (`-0.03308`), so the API returns HTTP `402 Payment Required`; top up at https://app.dataforseo.com/billing to resume live data.
- **Hybrid AI keyword research (2026-12-14)**: `/research` adds **Free AI Research** (Ollama/Gemini suggestions + Google Trends relative interest + SERP, no paid volume API) and **Google Data Research** (adds verified Google Ads metrics). A provider-independent AI manager handles selection/health/timeouts/retry/JSON validation/caching and records the provider, model and fallback on every result; missing providers fall back to the transparent internal rules engine. New `AiPreference` and `ResearchRun` models (migration `20261214150000_hybrid_ai_research`, additive + RLS), `POST/GET /api/research`, `GET /api/ai/status`, `GET/PUT /api/ai/settings`, and an AI settings card. Honesty rules: Trends is relative interest only; Free-mode volume is a labelled very-low-confidence estimate or null; Ads competition stays separate from the internal SEO difficulty estimate.
- **Ollama thinking disabled by default (2026-12-18)**: thinking-capable local models (detected via `/api/show`, cached per model) now get `think: false` for structured JSON tasks unless `OLLAMA_THINK=true`. Verified live with `best coffee grinder for espresso`: API run produced 9 keywords with AI intents/clusters in ~50 s; UI run produced 3 AI-suggested rows in ~23 s, recording `ollama` / `qwen3:4b`. Existing SERP and Trends providers were unavailable, so SEO difficulty/volume/trend stayed `null` and were labelled unavailable.
- **272 tests (all run, including the 24 integration tests)**; 21 Python Trends tests pass; lint clean; production build succeeds.
- **Trends auto-start (2026-12-07)**: `npm run dev` / `npm start` run `scripts/app.mjs`, which starts the FastAPI service (when the venv exists and `127.0.0.1:8001` is free), waits for `/health`, then launches Next.js and shuts both down together. `TRENDS_AUTOSTART=0` or `npm run dev:next` keeps Next alone.
- **Security hardening (2026-12-07)**: forwarded headers are ignored unless `TRUST_PROXY=true` (fixes guest-quota/rate-limit spoofing); rate-limit buckets are per caller; sessions carry `User.sessionVersion` (migration `20261207130000_session_version`) for revocation; guests cannot delete-all to reset the trial; login timing and duplicate-registration messaging no longer enumerate accounts; API public paths match exactly (`/api/metrics/status` now requires a session); dev reset is limited to `development`/`test`; CSP and standard security headers are set and `X-Powered-By` is disabled.
- **Responsive table cards (2026-12-05)**: every shared table keeps its desktop layout at 1024px+ and becomes one labelled card per row below that, via reusable `components/TableCards.js`. Cards preserve filters, sorting (including a mobile sort control), selection, pagination, actions, dark mode, and long-text wrapping without horizontal scrolling.
- **SEO difficulty + Ads competition (2026-12-05)**: Explorer shows a separately-labelled estimated organic SEO score (0–100, weighted backlinks/authority/content/SERP/exact-match with missing-data reweighting and confidence) and the verified Google Ads competition level/index, with sorting, SEO/Ads filters and a low-SEO/high-Ads opportunity filter. `POST /api/competition` reuses stored SERP snapshots for 6 hours and persists append-only `difficulty_score` metrics; no migration was needed. Live-verified with SerpAPI (Medium 57, low confidence); Ads remains unavailable until its OAuth refresh token is renewed.
- **Multi-user accounts + guest trial (2026-12-04)**: email/password auth with signed session cookies, per-account isolation, and a 5-keyword anonymous Explorer trial scoped by a hashed client IP. Guest keywords are claimed on sign-up/sign-in. Saving a keyword now shows a live progress panel while background metrics refresh, with an honest timeout when providers fail.
- Google Trends module: FastAPI service in `python-trends/`, authenticated Next.js proxy routes, persisted interest/regions/related queries/topics, `/trends` dashboard with comparison, history, pagination, CSV export and honest provider errors.
- Google Trends sources (2026-12-02): `TRENDS_PROVIDER=serpapi` uses SerpApi's documented commercial Google Trends endpoint (interest, regions, related queries/topics, trending, autocomplete) with the existing `SERP_EXTERNAL_*` key; `pytrends` remains the free experimental fallback; `official` still requires a private authorized endpoint. Live-verified end to end with `source: "serpapi"` rows.
- 46 API route files, 17 UI pages, 13 migrations applied (additive Trends schema + RLS + guest keyword scope + session versioning). Current schema includes project keyword `notes` and normalized `tags` (GIN-indexed).
- All metrics carry provenance (`verified` / `third_party` / `internal` / `sample` + provider label) and `capturedAt` timestamps; freshness indicators are computed locally from provider TTLs.
- Rate limiting on every mutating and provider-facing endpoint (in-memory, dev-only reset endpoint), Prisma parameterized queries everywhere, credentials never exposed to the client.
- Post-Week-8 hardening pass (uncommitted): RLS enabled **and forced** on every application table (migration `20261113000000_enable_rls`, policy `keywordlab_app_access` for the `keywordlab` role), optional `APP_ACCESS_TOKEN` gate in `middleware.js` for mutating API requests, safe error masking hardened (JSON parse errors no longer leak), security unit tests + RLS integration tests added — 97 tests passing (verified 2026-11-14: tests, lint, and build all green).
- Phase 2 pass (2026-11-14, verified): multi-seed bulk discovery (up to 10 seeds, cross-seed dedup + attribution), CSV/JSON export (`/api/export`, scopes database/collection/project, real `/reports` page), real `/saved` page with bulk "remove from project", bulk keyword deletion (`DELETE /api/keywords`) with selection UI, client-side filter + sortable columns in `/explorer`, `summaryForRows` object-shape bug fixed. 116 tests (13 integration), e2e walk 31/31, lint clean, build compiles. Audit + plan in `docs/PHASE2_AUDIT.md`.
- Phase 2 follow-up volume (2026-11-20, verified): research notes + normalized tags on project keywords (`PATCH /api/saved`, `/saved` editor + tag filter, notes/tags in detail and export), UI-shaped discovery payload fix, Font Awesome menu icons, Midnight Black/Electric Blue/Sunset Orange palette, and XLSX export (`exceljs`; frozen-header Keywords sheet + About sheet). 147 tests, e2e 35/35, lint clean, build compiles.
- Honest-metrics hardening (2026-11-20, verified): corrected `METRICS_NOTICE` to describe the labelled Trends-calibration estimate instead of denying estimates exist; internal intent/opportunity/difficulty/volume-estimate metrics and GSC `gsc_*` metrics are now append-only; per-provider request budgets (`lib/providerBudget.js`) cap outbound Autocomplete/Trends/Ads/GSC/external calls across routes, jobs and helpers. 155 tests, e2e 35/35, lint clean, build compiles.
- API error masking sweep (2026-11-21, verified): every route now returns errors via `errorResponse`/`safeErrorMessage`; only known validation messages pass through as 400, while Prisma/network/unexpected errors become the route's 503 fallback. Bulk-save item errors are masked individually. New `tests/apiErrors.test.js` covers every formerly leaking route. 177 tests, e2e 35/35, lint clean, build compiles.
- Docker is no longer installed on this machine; the 5433 database now runs as a dedicated local PostgreSQL 14 instance (data dir `~/Library/Application Support/KeywordLab/pgdata`, log alongside it). Start with `pg_ctl -D "$HOME/Library/Application Support/KeywordLab/pgdata" -l "$HOME/Library/Application Support/KeywordLab/postgres.log" -o "-p 5433" start`, then `npx prisma migrate deploy` if the data dir was recreated. `docker-compose.yml` remains valid if Docker returns.

## Known bugs

- Google Ads verified status (2026-12-11): the refresh token exchanges successfully and `http://127.0.0.1:53682/oauth2callback` is accepted by Google. The provider now targets the supported **v26** route (`POST /v26/customers/{id}:generateKeywordHistoricalMetrics`) with the v26 body (`keywords`, `geoTargetConstants`, `language`, `keywordPlanNetwork: "GOOGLE_SEARCH"`), so the intermittent HTML 404 is fixed. Two separate blockers remain: (1) the Cloud project has **explorer** developer access, so the method returns `403 DEVELOPER_TOKEN_NOT_APPROVED` until Basic/Standard access is approved; (2) the configured `GOOGLE_ADS_LOGIN_CUSTOMER_ID` (`706740…1821`) is not a manager of the accessible accounts (`354069…0776`, `353700…9162`) and must be unset or corrected, otherwise the call returns `403 USER_PERMISSION_DENIED`.
- None currently reproducing. Historical fixes: React Client Manifest corruption after `npm install` while `next dev` runs (workaround documented: restart dev server); `.next` cache corruption when `npm run build` runs while dev is up (documented: `rm -rf .next`).
- Google Trends returns HTTP 429 frequently from this machine — handled honestly (labelled failure, cached data served), not a bug in KeywordLab.

## Unfinished functionality

- Research notes and keyword tagging are implemented: `ProjectKeyword.notes` + normalized `ProjectKeyword.tags`, editable on `/saved` via `PATCH /api/saved`, filterable by tag, shown in keyword detail, and exported with project scopes.
- The volume estimation model exists but is intentionally coarse (very-low-confidence wide bands from Trends interest only). Refinements — e.g. long-tail specificity adjustments or per-market calibration — are possible but must keep the documented, non-fabricated approach.
- Google Ads, Search Console, and external SERP providers are untested against live endpoints (no credentials configured); their request/parsing logic is unit-tested with documented response shapes.
- Guest quota keys on the trusted client IP. Forwarded headers are ignored unless `TRUST_PROXY=true`, which must be set only when a trusted proxy (Vercel, Cloudflare, nginx) supplies them. Direct local use shares the `local` bucket. Rotating `AUTH_SECRET` intentionally resets guest quotas.
- `npm audit` reports 24 advisories (3 critical, 5 high) concentrated in dev/build tooling; available fixes are semver-major (Next 16, Prisma 7, Vitest 5). No runtime path evaluates untrusted build input; revisit at the next framework upgrade.

## External API dependencies (all optional)

- Google Ads API (verified metrics) — not configured.
- Google Trends (free, relative interest) — used; rate-limited by Google. SerpApi is now available as a paid, documented reliability path when configured.
- Google Search Console API (own properties) — not configured.
- External SERP provider (vendor-neutral adapter) — not configured.

## Recommended next tasks

1. Add UI pagination for the Database/Explorer tables (backend offset support already exists).
2. Add real provider credentials and live-test Ads/GSC flows end to end (verified volume then replaces the estimate automatically).
