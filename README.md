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
