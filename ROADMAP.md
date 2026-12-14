# ROADMAP

Eight milestones for KeywordLab. Status is kept accurate as work progresses.

| # | Milestone | Status | Summary |
|---|---|---|---|
| 1 | Foundation | ✅ Done | Next.js 15 + React 19 + Prisma/PostgreSQL skeleton, app shell with 12 modules, UI primitives, projects, keywords, overview dashboard. |
| 2 | Keyword discovery engine | ✅ Done | Google Autocomplete (related/questions/alphabet), Google Trends related queries (honest failures), local long-tail combinations; dedupe, 24 h suggestion cache, bulk save. |
| 3 | Keyword metrics and data integration | ✅ Done | Google Ads historical metrics (OAuth2, verified), free Trends interest fallback (labelled third-party), credential checklist, TTL caching, metrics columns on Explorer. |
| 4 | SEO intelligence engine | ✅ Done | Rules-based intent classification, SERP-based difficulty (insufficient-data/limited/full states), configurable opportunity score with explanations, 4-mode clustering (union-find + Fuse.js), long-tail analysis. |
| 5 | SERP and competitor research | ✅ Done | SERP snapshots with full provenance labels, import (user-supplied URLs), optional external provider, Search Console discovery + position history, snapshot diffing, domain comparison, top-page analysis. |
| 6 | Trends and keyword database | ✅ Done | Reusable keyword database with history/freshness, monthly metrics history in KeywordTrend, trend visualization (Recharts), country comparison, collections, ProviderCache, background research jobs, performance indexes. |
| 7 | Saved keywords, reports, exports | ✅ Done | `/saved` with bulk remove, research notes + normalized tags, `/reports` with CSV/JSON/XLSX export (database/collection/project scopes, provenance columns, 1,000-row cap). |
| 8 | Testing, security, optimization, documentation | ✅ Done | 177 tests (unit + DB roundtrip + API integration + route error masking), 35-check HTTP e2e walk, input validation audit, rate limits + provider budgets, centralized safe error handling (only validation messages pass; all internals masked as 503), pagination, caching, DEVELOPMENT_STATUS/ROADMAP/CHANGELOG + full README ops sections. |

## Non-negotiable rules across all milestones

- Never fabricate metrics; label provenance (Google Ads / Google Trends / Search Console / external provider / internal / imported / demo).
- Never treat Trends interest as search volume; never treat Ads competition as organic difficulty.
- Optional providers, graceful honest degradation, no scraping, no bypassing protections.
- Keep the app runnable after every milestone; fix regressions before new features.
