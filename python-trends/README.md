# python-trends — Google Trends microservice

FastAPI service that collects Google Trends data for the KeywordLab /
researchkeyword.online Next.js app. The Next.js server is the only caller; it
authenticates with a shared `X-Trends-Key` header and proxies the results.

> **Honesty note:** Google has no public official Google Trends API. You have
> two supported data sources:
>
> - **`serpapi` (recommended)** — SerpApi's documented, commercial Google Trends
>   endpoint. Paid, keyed, stable JSON, includes trending and autocomplete.
>   Responses are labelled `provider: "serpapi"` and are not marked experimental.
> - **`pytrends` (free, experimental)** — an unofficial scraper. Google
>   rate-limits or blocks it unpredictably; every response is labelled
>   `experimental`.
>
> Neither path invents data, bypasses CAPTCHAs, or evades rate limits. A
> failure is returned as an explicit error. `TRENDS_PROVIDER=official` remains
> for organizations that already have a private, authorized Trends endpoint.

## Requirements

- Python 3.11 or newer (3.12 recommended; PyTrends/pandas compatibility)
- Network access to Google Trends (directly for PyTrends, or via SerpApi)
- A SerpApi key if `TRENDS_PROVIDER=serpapi`
- The Next.js app from the repository root

## Setup

```bash
cd python-trends
python3.12 -m venv .venv
./.venv/bin/pip install -r requirements.txt
cp .env.example .env
# 1. put the SAME key as the root .env TRENDS_API_KEY into TRENDS_API_KEY here
# 2. recommended: TRENDS_PROVIDER=serpapi + SERP_EXTERNAL_API_KEY=...
#    (reuse the app's existing SERP_EXTERNAL_* values; one key serves both)
./.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8001
```

From the repository root you can use:

```bash
npm run trends:setup   # create venv + install requirements
npm run trends:dev     # run on 127.0.0.1:8001
npm run trends:test    # pytest
```

Health check:

```bash
curl http://127.0.0.1:8001/health
```

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `TRENDS_API_KEY` | — | Required shared secret for every data endpoint. |
| `TRENDS_PROVIDER` | `pytrends` | `serpapi` (documented commercial API), `pytrends` (free, experimental), or `official`. |
| `TRENDS_LANGUAGE` | `en-US` | Google Trends `hl` value. |
| `TRENDS_TIMEZONE` | `300` | Google Trends `tz` offset in minutes. |
| `TRENDS_CACHE_TTL` | `3600` | TTL cache seconds for successful responses. |
| `TRENDS_HOST` / `TRENDS_PORT` | `127.0.0.1` / `8001` | Bind address. |
| `TRENDS_REQUEST_TIMEOUT` | `20` | Upstream timeout seconds. |
| `TRENDS_RATE_LIMIT_PER_MINUTE` | `30` | In-process sliding-window limit per client IP. |
| `SERP_EXTERNAL_ENDPOINT` | `https://serpapi.com/search.json` | SerpApi endpoint used when `TRENDS_PROVIDER=serpapi`. |
| `SERP_EXTERNAL_API_KEY` | — | SerpApi key. Shared with the Next.js external SERP provider. |
| `TRENDS_SERPAPI_TIMEOUT` | `90` | SerpApi timeout seconds. Related/topics calls can take 30–60 s. |
| `TRENDS_OFFICIAL_ENDPOINT` | — | Only if you have an authorized Trends endpoint. |
| `TRENDS_OFFICIAL_API_KEY` | — | Bearer token for that endpoint. |

`urllib3` is pinned below 2.0 because PyTrends 4.9.2 constructs `Retry(method_whitelist=...)`,
which urllib3 2 removed. Without the pin every request fails with `TypeError`.

## Endpoints

All data endpoints require `X-Trends-Key`. Validation errors return HTTP 422;
provider failures return an explicit JSON error (`ok: false`) with a `kind` such
as `rate_limited`, `blocked`, `timeout`, `not_configured`, or `provider_error`.

| Method | Path | Body / query |
| --- | --- | --- |
| GET | `/health` | public, no secrets returned |
| POST | `/interest` | `{ keywords: string[], country, timeframe, language }` |
| POST | `/compare` | same, requires 2–5 distinct keywords |
| POST | `/regions` | same (region scores are for the first keyword) |
| POST | `/related-queries` | same |
| POST | `/related-topics` | same |
| POST | `/suggestions` | `{ keyword, country, language }` |
| GET | `/trending` | `?country=US&language=en-US` |

Supported countries: US, GB, PK, CA, AU, IN, DE, FR, AE, SA, BR, ES, IT, NL,
SE, JP, KR, MX, NG, ZA. Timeframes: `now 7-d`, `today 1-m`, `today 3-m`,
`today 12-m`, `today 5-y`, `all`.

Every success response follows:

```json
{
  "ok": true,
  "provider": "serpapi",
  "source": "Google Trends via SerpApi (commercial API)",
  "cached": false,
  "collected_at": "2026-11-23T17:00:00+00:00",
  "notice": "…scores are relative indices 0–100, not search volume…",
  "data": {}
}
```

## Known limitations

- **No official public API.** `TRENDS_PROVIDER=official` returns
  `not_configured` unless `TRENDS_OFFICIAL_ENDPOINT` points at an authorized
  endpoint. It never silently falls back to another provider. Use `serpapi`
  for a documented commercial Google Trends API.
- **Cost and quota.** SerpApi bills per search. One dashboard collection uses
  up to five searches (interest, regions, related queries, related topics,
  suggestions) plus one for trending. Responses are cached for
  `TRENDS_CACHE_TTL`; quota exhaustion is reported as `rate_limited`.
- **Latency.** SerpApi related-topic calls can take 30–60 seconds. The Next.js
  proxy waits up to 75 s and the service up to `TRENDS_SERPAPI_TIMEOUT`.
- **Rate limits (PyTrends).** Google answers with HTTP 429 `/sorry/` pages from
  some IPs. The service reports `rate_limited` and stops. Retry later, or use
  Google Ads search volume for absolute numbers.
- **Trending searches.** Available through SerpApi
  (`google_trends_trending_now`). PyTrends' `trending_searches` is unreliable
  and currently fails for the tested countries; the API reports that honestly.
- **Related topics.** Google sometimes returns an empty `rankedList` for topics
  even when queries are available. Empty is returned as empty.
- **Normalization.** Scores are per-request relative indices. Never compare
  values from two separate requests, and never treat them as search volume.
- **Single-process cache/rate limit.** Run one worker, or accept per-worker
  windows when scaling horizontally.

## Tests

```bash
./.venv/bin/python -m pytest -q
```

21 tests cover authentication, validation, normalization, caching, rate
limiting, provider error mapping, empty related buckets, the official
provider's `not_configured` behavior, and SerpApi payload parsing (interest,
regions, related queries/topics, suggestions, trending, auth errors). They never
call Google or SerpApi.

## Production notes

Deploy behind a private network or on the same host as Next.js. Do not expose
port 8001 publicly. Set a long random `TRENDS_API_KEY` in both environments and
keep it out of git. Use `TRENDS_PROVIDER=serpapi` for reliable production
collection, and `TRENDS_PROVIDER=pytrends` only with the experimental label
visible in the UI.
