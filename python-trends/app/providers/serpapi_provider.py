"""SerpApi provider.

Google does not publish a public official Google Trends API. SerpApi runs a
documented, commercial Google Trends endpoint (``engine=google_trends``) and
returns stable JSON for interest, regions, related queries and related topics.
It also exposes Trending Now and Google Autocomplete, which fills the gaps that
PyTrends leaves unreliable.

This provider is paid and keyed: it never runs unless ``TRENDS_PROVIDER=serpapi``
and an API key are both configured, and it never falls back silently to an
unofficial scraper. Scores remain Google's relative 0-100 indices; they are
never search volume.
"""
import logging
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import requests

from ..config import settings
from .base import ProviderError, TrendsProvider

logger = logging.getLogger("trends.serpapi")

NO_RESULTS_MARKERS = (
    "didn't return any results",
    "did not return any results",
    "no results",
    "hasn't returned any results",
)


def _timestamp_to_iso(value: Any) -> Optional[str]:
    try:
        return datetime.fromtimestamp(int(value), tz=timezone.utc).isoformat()
    except (TypeError, ValueError, OSError):
        return None


def _numeric(value: Any) -> Optional[float]:
    """Pull a number out of SerpApi's sometimes-stringy labels.

    Related query ``value`` is a display label such as "+4,500%" or "Breakout",
    while ``extracted_value`` is numeric. Prefer the number when present.
    """
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value).strip().replace(",", "").replace("%", "").replace("+", "")
    try:
        return float(text)
    except ValueError:
        return None


class SerpApiProvider(TrendsProvider):
    name = "serpapi"
    experimental = False

    def __init__(self, endpoint: str = "", api_key: Optional[str] = None, timeout: int = 0):
        # An explicit empty api_key means "not configured"; only None falls back
        # to the environment. Tests rely on this to stay offline.
        self.endpoint = (endpoint or settings.serpapi_endpoint or "https://serpapi.com/search.json").strip()
        self.api_key = (settings.serpapi_api_key if api_key is None else api_key or "").strip()
        self.timeout = timeout or settings.serpapi_timeout

    def _require(self) -> None:
        if not self.api_key:
            raise ProviderError(
                "TRENDS_PROVIDER=serpapi requires SERP_EXTERNAL_API_KEY. "
                "Add a SerpApi key, or switch to TRENDS_PROVIDER=pytrends (experimental).",
                503,
                "not_configured",
            )
        if not self.endpoint.startswith("https://"):
            raise ProviderError(
                "SERP_EXTERNAL_ENDPOINT must be an HTTPS URL (for example https://serpapi.com/search.json).",
                500,
                "misconfigured",
            )

    def _call(self, params: Dict[str, Any], allow_empty: bool = False) -> Dict[str, Any]:
        """Request one SerpApi page with bounded retries and honest errors."""
        self._require()
        query = {key: value for key, value in params.items() if value not in (None, "")}
        query["api_key"] = self.api_key

        last_status: Optional[int] = None
        for attempt in range(3):
            try:
                response = requests.get(self.endpoint, params=query, timeout=self.timeout)
            except requests.Timeout as error:
                if attempt < 2:
                    time.sleep(2 ** attempt)
                    continue
                raise ProviderError(
                    "SerpApi did not respond in time. No data was invented; try again shortly.",
                    503,
                    "timeout",
                ) from error
            except requests.RequestException as error:
                raise ProviderError(
                    f"SerpApi is unreachable ({type(error).__name__}).",
                    502,
                    "network",
                ) from error

            last_status = response.status_code
            if response.status_code in (401, 403):
                raise ProviderError(
                    "SerpApi rejected the configured key (HTTP 401/403). Check SERP_EXTERNAL_API_KEY.",
                    503,
                    "not_configured",
                )
            if response.status_code == 429 or response.status_code >= 500:
                if attempt < 2:
                    retry_after = _numeric(response.headers.get("Retry-After"))
                    time.sleep(min(max(retry_after or 2 ** attempt, 2 ** attempt), 30))
                    continue
                if response.status_code == 429:
                    raise ProviderError(
                        "SerpApi rate limit or monthly search quota reached (HTTP 429). "
                        "No data was invented; retry later or raise the SerpApi plan.",
                        503,
                        "rate_limited",
                    )
                raise ProviderError(
                    f"SerpApi returned HTTP {response.status_code} after retries.",
                    502,
                    "http",
                )

            try:
                body = response.json()
            except ValueError as error:
                raise ProviderError("SerpApi returned a non-JSON body.", 502, "invalid_body") from error
            if not isinstance(body, dict):
                raise ProviderError("SerpApi returned an unexpected JSON payload.", 502, "invalid_body")

            error_text = body.get("error")
            if error_text:
                lowered = str(error_text).lower()
                if allow_empty and any(marker in lowered for marker in NO_RESULTS_MARKERS):
                    return {}
                if "invalid api key" in lowered:
                    raise ProviderError(
                        "SerpApi rejected the configured key. Check SERP_EXTERNAL_API_KEY.",
                        503,
                        "not_configured",
                    )
                if "plan" in lowered or "quota" in lowered or "credit" in lowered:
                    raise ProviderError(
                        "SerpApi reports that the search quota for this plan is exhausted.",
                        503,
                        "rate_limited",
                    )
                raise ProviderError(f"SerpApi error: {str(error_text)[:300]}", 502, "provider_error")
            if response.status_code >= 400:
                raise ProviderError(
                    f"SerpApi returned HTTP {response.status_code}.",
                    502,
                    "http",
                )
            return body

        raise ProviderError(
            f"SerpApi failed after retries (HTTP {last_status}).",
            502,
            "http",
        )

    def _trends_params(self, keywords: List[str], country: str, timeframe: str, language: str, data_type: str) -> Dict[str, Any]:
        return {
            "engine": "google_trends",
            "q": ",".join(keywords[:5]),
            "geo": country.upper(),
            "hl": language,
            "date": timeframe,
            "data_type": data_type,
        }

    def interest_over_time(self, keywords: List[str], country: str, timeframe: str, language: str) -> Dict[str, Any]:
        body = self._call(self._trends_params(keywords, country, timeframe, language, "TIMESERIES"), allow_empty=True)
        timeline = ((body.get("interest_over_time") or {}).get("timeline_data")) or []
        series: Dict[str, List[Dict[str, Any]]] = {keyword: [] for keyword in keywords}
        for point in timeline:
            date = _timestamp_to_iso(point.get("timestamp")) or str(point.get("date") or "")
            if not date:
                continue
            for row in point.get("values") or []:
                query = row.get("query")
                if not query:
                    try:
                        query = keywords[int(row.get("query_index", 0))]
                    except (IndexError, TypeError, ValueError):
                        continue
                if query not in series:
                    continue
                value = row.get("extracted_value", row.get("value"))
                number = _numeric(value)
                if number is None:
                    continue
                series[query].append({"date": date, "value": number})
        return {
            "series": series,
            "points": len(next(iter(series.values()), [])),
        }

    def interest_by_region(self, keywords: List[str], country: str, timeframe: str, language: str) -> Dict[str, Any]:
        # Google Trends' region chart accepts exactly one query per request.
        # Do not send `region` here: SerpApi rejects region=COUNTRY with
        # "Google Trends couldn't process this request", while omitting it
        # returns the same country subregions PyTrends reports (US-WY, ...).
        params = self._trends_params(keywords[:1], country, timeframe, language, "GEO_MAP_0")
        body = self._call(params, allow_empty=True)
        rows = []
        for row in body.get("interest_by_region") or []:
            rows.append(
                {
                    "region": row.get("location") or row.get("region"),
                    "code": row.get("geo") or row.get("region_code"),
                    "value": row.get("extracted_value", row.get("value")),
                }
            )
        return {"regions": rows}

    def _related(self, keywords: List[str], country: str, timeframe: str, language: str, data_type: str) -> Dict[str, Any]:
        keyword = keywords[0]
        params = self._trends_params(keywords[:1], country, timeframe, language, data_type)
        body = self._call(params, allow_empty=True)
        container = body.get("related_queries" if data_type == "RELATED_QUERIES" else "related_topics") or {}
        result: Dict[str, List[Dict[str, Any]]] = {}
        for kind in ("top", "rising"):
            rows = []
            for row in container.get(kind) or []:
                if data_type == "RELATED_QUERIES":
                    label = row.get("query")
                    topic_id = None
                else:
                    topic = row.get("topic") or {}
                    label = topic.get("title")
                    topic_id = topic.get("value")
                if not label:
                    continue
                rows.append(
                    {
                        "query" if data_type == "RELATED_QUERIES" else "topic": label,
                        "score": _numeric(row.get("extracted_value", row.get("value"))),
                        "topicId": topic_id,
                    }
                )
            result[kind] = rows
        return {"related": {keyword: result}}

    def related_queries(self, keywords: List[str], country: str, timeframe: str, language: str) -> Dict[str, Any]:
        return self._related(keywords, country, timeframe, language, "RELATED_QUERIES")

    def related_topics(self, keywords: List[str], country: str, timeframe: str, language: str) -> Dict[str, Any]:
        return self._related(keywords, country, timeframe, language, "RELATED_TOPICS")

    def suggestions(self, keyword: str, country: str, language: str) -> Dict[str, Any]:
        body = self._call(
            {
                "engine": "google_autocomplete",
                "q": keyword,
                "gl": country.lower(),
                "hl": language.split("-")[0],
            },
            allow_empty=True,
        )
        rows = []
        for row in body.get("suggestions") or []:
            title = row.get("value") or row.get("title")
            if not title:
                continue
            rows.append(
                {
                    "title": title,
                    "type": row.get("type") or "QUERY",
                    "topicId": None,
                }
            )
        return {"suggestions": rows}

    def trending_searches(self, country: str, language: str) -> Dict[str, Any]:
        body = self._call(
            {
                "engine": "google_trends_trending_now",
                "geo": country.upper(),
                "hl": language,
            },
            allow_empty=True,
        )
        rows = []
        for row in body.get("trending_searches") or []:
            title = row.get("query") or row.get("title")
            if title:
                rows.append({"title": title})
        return {"trending": rows}
