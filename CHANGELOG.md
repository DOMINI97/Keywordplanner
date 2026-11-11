# CHANGELOG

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
