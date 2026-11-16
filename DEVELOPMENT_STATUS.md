# DEVELOPMENT_STATUS

Last updated: Phase 2 pass complete (post-Week-8 hardening + personal research workflow).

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
| Week 7 – **spec never provided** | ❌ Not implemented | — |
| Week 8 – Testing, security, optimization, documentation | ✅ Complete | (this milestone) |

## Current state

- **97 tests passing** (81 unit / logic / database roundtrip with the dev server down, all 97 with `npm run dev` up for the 9 API integration tests) + 31-check HTTP e2e walk (`npm run test:e2e`). Lint clean, production build compiles.
- 24 API routes, 13 UI modules in the sidebar, 6 migrations applied.
- All metrics carry provenance (`verified` / `third_party` / `internal` / `sample` + provider label) and `capturedAt` timestamps; freshness indicators are computed locally from provider TTLs.
- Rate limiting on every mutating and provider-facing endpoint (in-memory, dev-only reset endpoint), Prisma parameterized queries everywhere, credentials never exposed to the client.
- Post-Week-8 hardening pass (uncommitted): RLS enabled **and forced** on every application table (migration `20261113000000_enable_rls`, policy `keywordlab_app_access` for the `keywordlab` role), optional `APP_ACCESS_TOKEN` gate in `middleware.js` for mutating API requests, safe error masking hardened (JSON parse errors no longer leak), security unit tests + RLS integration tests added — 97 tests passing (verified 2026-11-14: tests, lint, and build all green).
- Phase 2 pass (2026-11-14, verified): multi-seed bulk discovery (up to 10 seeds, cross-seed dedup + attribution), CSV/JSON export (`/api/export`, scopes database/collection/project, real `/reports` page), real `/saved` page with bulk "remove from project", bulk keyword deletion (`DELETE /api/keywords`) with selection UI, client-side filter + sortable columns in `/explorer`, `summaryForRows` object-shape bug fixed. 116 tests (13 integration), e2e walk 31/31, lint clean, build compiles. Audit + plan in `docs/PHASE2_AUDIT.md`.
- Phase 2 volume estimation (2026-11-14, verified): documented low-confidence calibration from stored Google Trends interest to wide monthly-search ranges (`lib/estimate.js`); surfaced in `/database`, `/explorer`, keyword detail, exports, and the opportunity engine (`estimated` state, midpoint scoring, explicit non-verified labelling); persisted as internal `volume_estimate` metrics with full provenance. 129 tests, e2e 31/31, lint clean, build compiles.
- Docker is no longer installed on this machine; the 5433 database now runs as a dedicated local PostgreSQL 14 instance (data dir `~/Library/Application Support/KeywordLab/pgdata`, log alongside it). Start with `pg_ctl -D "$HOME/Library/Application Support/KeywordLab/pgdata" -l "$HOME/Library/Application Support/KeywordLab/postgres.log" -o "-p 5433" start`, then `npx prisma migrate deploy` if the data dir was recreated. `docker-compose.yml` remains valid if Docker returns.

## Known bugs

- None currently reproducing. Historical fixes: React Client Manifest corruption after `npm install` while `next dev` runs (workaround documented: restart dev server); `.next` cache corruption when `npm run build` runs while dev is up (documented: `rm -rf .next`).
- Google Trends returns HTTP 429 frequently from this machine — handled honestly (labelled failure, cached data served), not a bug in KeywordLab.

## Unfinished functionality

- Research notes and keyword tagging remain unimplemented (`ProjectKeyword.notes` is unused); the task allows these as workspace features.
- The volume estimation model exists but is intentionally coarse (very-low-confidence wide bands from Trends interest only). Refinements — e.g. long-tail specificity adjustments or per-market calibration — are possible but must keep the documented, non-fabricated approach.
- Google Ads, Search Console, and external SERP providers are untested against live endpoints (no credentials configured); their request/parsing logic is unit-tested with documented response shapes.
- Authentication is intentionally absent (single-user local deployment).

## External API dependencies (all optional)

- Google Ads API (verified metrics) — not configured.
- Google Trends (free, relative interest) — used; rate-limited by Google.
- Google Search Console API (own properties) — not configured.
- External SERP provider (vendor-neutral adapter) — not configured.

## Recommended next tasks

1. Add research notes and keyword tagging (the `ProjectKeyword.notes` field already exists).
2. Add real provider credentials and live-test Ads/GSC flows end to end (verified volume then replaces the estimate automatically).
