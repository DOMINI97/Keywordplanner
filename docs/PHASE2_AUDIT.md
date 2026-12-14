# Phase 2 Audit — KeywordLab (Personal Research Intelligence)

Audited: 2026-11-14, at commit after the post-Week-8 hardening pass.
Scope: full inspection of `lib/`, `app/`, `components/`, `prisma/schema.prisma`, `tests/`, docs.

## 1. What already satisfies the three principles

### Principle 2 — Discovery engine without Ads API (built in Weeks 2–6)
- Modular provider registry `lib/providers/index.js` with independent adapters:
  `googleAutocomplete`, `googleTrends`/`trendsInterest` (relative interest),
  `local_combinations` (modifier prefixes/suffixes, years), plus optional
  `googleAds`, `googleSearchConsole`, `serpExternal` that no-op honestly when
  unconfigured.
- Pipeline in `lib/discovery.js`: normalization → per-provider collection →
  cross-provider dedup (`mergeSuggestions`, Map keyed on normalized term) →
  rank (multi-source first) → cap 300. Source and kind tracking per term.
- Provider independence: a failing provider returns `status: "failed"` and the
  remaining providers still contribute results (`lib/discovery.js:104`).
- Discovery caching: `SuggestionSnapshot` (24 h TTL) keyed on
  provider+seed+language+country+modes; `ApiUsage` records every live call.
- Spaced requests (150 ms default) and per-bucket rate limiting on the route.

### Principle 3 — Honest metrics (built in Weeks 3–8)
- Every stored metric carries `source` (`verified`/`third_party`/`internal`/
  `sample`), `provider`, and `capturedAt`; freshness computed locally from the
  same provider TTLs used to avoid repeat requests (`lib/database.js`).
- No fabricated volume: `assertNotPresentedAsGoogleVolume` guard
  (`lib/sources.js`); opportunity scoring returns `insufficient_data` without
  real volume (`lib/intelligence/opportunity.js`); difficulty returns
  `insufficient_data`/`limited` without SERP/backlink evidence
  (`lib/intelligence/difficulty.js`).
- Google Trends is always labelled a relative 0–100 index, never volume.
- Historical metric rows are append-only (`KeywordMetric`), so provenance and
  history survive refreshes.

### Opportunity engine (Week 4)
- Documented weighted formula (volume 0.5 / competition 0.3 / intent 0.2 by
  default) with per-factor breakdown and plain-language explanations; missing
  inputs redistribute weight or produce `insufficient_data`.

## 2. Deficiencies found (prioritized)

| # | Gap | Evidence | Priority |
|---|---|---|---|
| 1 | No CSV/JSON export anywhere; `/reports` is a stub | `app/reports/page.js` | Highest |
| 2 | Single seed per discovery run; bulk seed processing missing | `runDiscovery({ seed })` | Highest |
| 3 | `/saved` stub; `ProjectKeyword.saved` never surfaced | `app/saved/page.js` | High |
| 4 | No keyword removal: `DELETE /api/keywords` absent (405) | API route | High |
| 5 | No table filtering/sorting; `DataTable` is static | `components/ui.js` | Medium |
| 6 | No volume estimation model (task allows a documented estimate) | `lib/metrics.js` notice | Medium |
| 7 | No research notes / tagging UI (`ProjectKeyword.notes` unused) | schema | ✅ Done — notes + normalized tags, `PATCH /api/saved`, `/saved` editor + tag filter |
| 8 | Explorer page lacks selection → save → export loop | `app/explorer/page.js` | Medium |
| 9 | Phase 2 tests and docs absent | tests/ | High |

## 3. Data quality / performance notes
- `SuggestionSnapshot` upsert per provider is fine; bulk seeds multiply live
  calls, so spacing and cache hits matter (bulk cap required).
- `listKeywordDatabase` caps at 200 rows per call; export must paginate.
- DELETE keywords cascades to metrics/SERP/trends/collections by schema design
  (`onDelete: Cascade`) — bulk delete must confirm intent client-side.

## 4. Improvement plan implemented for Phase 2
1. Multi-seed bulk discovery (API + `/suggestions` UI), cap 10 seeds, merged
   dedup across seeds with per-term seed attribution.
2. Export engine: `lib/export.js` + `GET /api/export` (CSV/JSON, scopes:
   database / collection / project, paginated) + real `/reports` page.
3. Saved keywords: `GET/DELETE /api/saved` + real `/saved` page (remove from
   project, bulk ops).
4. Keyword removal: `DELETE /api/keywords` (bulk delete from the database).
5. `DataTable` upgrades: optional client-side filter, sortable columns
   (`sortValue`), keeping existing call sites unchanged.
6. Tests for every new pure function + integration tests for new endpoints.

## 5. Phase 2 addendum: documented volume estimation (2026-11-14)

Gap #6 from the table above is now implemented:

- `lib/estimate.js` — fixed, documented calibration from the stored Google
  Trends relative-interest index (0–100) onto eight wide, overlapping monthly
  search bands; confidence always `very_low`; refuses (insufficient_data) on
  zero/missing interest. Provenance (input row + capturedAt + staleness),
  methodology sentence, and estimation timestamp ship with every estimate.
- Surfaces: `listKeywordDatabase` rows + keyword detail + country comparison
  + collection listings (only when verified volume is absent), `/explorer`
  rows via `listKeywords`, the `/database` detail estimate card, export
  columns (`volume_estimate_min/max/confidence`), and the opportunity engine
  (`state: "estimated"`, midpoint scoring, explicit "not verified volume"
  explanation, `estimateSource: google_trends_calibration`).
- Persistence: the intelligence engine stores the estimate as an internal
  `volume_estimate` metric whose `raw` keeps range, inputs, methodology, and
  `estimatedAt` — so estimation history is auditable.
- Verified: 138 tests with the server down / 155 with the dev server up, e2e 35/35, lint clean, build ok. (Counts refreshed after the notes/tagging, XLSX and honest-metrics follow-ups.)

## 6. Phase 2 follow-up 3: API error masking sweep (2026-11-21)

- `lib/http.js` now uses an allowlist: only known user-facing validation
  prefixes pass through; Prisma failures, connection errors and unexpected
  exceptions are replaced by each route's generic fallback and returned as 503.
  `Project` and `Fetch` were added to the validation prefixes.
- All remaining routes that returned raw `error.message` were converted to
  `errorResponse` (discovery, keywords, metrics, intelligence, projects, saved,
  export, SERP lookup/import/analyze, trends refresh, jobs run, Search Console).
  `POST /api/discovery/save` masks each per-term failure with
  `safeErrorMessage`.
- `tests/apiErrors.test.js` drives the real route handlers with mocked data
  layers: every formerly leaking route is checked for a masked 503 fallback,
  validation messages keep their 400 status, and bulk-save item errors are
  checked individually.
- Verified: 160 tests with the server down / 177 with the dev server up,
  e2e 35/35, lint clean, production build compiles.
