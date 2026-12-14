"""Experimental PyTrends provider.

PyTrends talks to Google's internal Trends endpoints. It is unofficial: Google
can change or block it at any time. We never attempt to bypass CAPTCHAs or rate
limits and we surface failures instead of inventing data.
"""
import json
import logging
from typing import Any, Dict, List

from .base import ProviderError, TrendsProvider

logger = logging.getLogger("trends.pytrends")

COUNTRY_TO_PN = {
    "US": "united_states",
    "GB": "united_kingdom",
    "CA": "canada",
    "AU": "australia",
    "IN": "india",
    "DE": "germany",
    "FR": "france",
    "PK": "pakistan",
    "AE": "united_arab_emirates",
    "SA": "saudi_arabia",
    "BR": "brazil",
    "ES": "spain",
    "IT": "italy",
    "NL": "netherlands",
    "SE": "sweden",
    "JP": "japan",
    "KR": "south_korea",
    "MX": "mexico",
    "NG": "nigeria",
    "ZA": "south_africa",
}


class PyTrendsProvider(TrendsProvider):
    name = "pytrends"
    experimental = True

    def __init__(self, language: str = "en-US", timezone: int = 300, timeout: int = 20):
        self.language = language
        self.timezone = timezone
        self.timeout = timeout

    @staticmethod
    def _wrap(error: Exception, action: str) -> ProviderError:
        """Translate opaque provider exceptions into honest, concise messages.

        Google's 429/verification responses are rate limiting, not a bug we
        should retry forever, and we never attempt to bypass a CAPTCHA.
        """
        text = str(error)
        lowered = text.lower()
        if "429" in text or "too many" in lowered or "rate limit" in lowered:
            return ProviderError(
                "Google Trends is temporarily rate-limiting this server (HTTP 429). "
                "No data was invented; try again later or use Google Ads search volume.",
                503,
                "rate_limited",
            )
        if "captcha" in lowered or "/sorry/" in lowered:
            return ProviderError(
                "Google Trends served a verification page. This service does not bypass CAPTCHAs; try again later.",
                503,
                "blocked",
            )
        return ProviderError(f"{action} failed: {type(error).__name__}.", 502, "provider_error")

    def _client(self):
        try:
            from pytrends.request import TrendReq
        except ImportError as error:  # pragma: no cover - dependency guard
            raise ProviderError("PyTrends is not installed on the Trends service.", 503, "not_installed") from error
        return TrendReq(
            hl=self.language,
            tz=self.timezone,
            timeout=(10, self.timeout),
            retries=2,
            backoff_factor=1.0,
        )

    def _build(self, client, keywords: List[str], country: str, timeframe: str, language: str):
        client.build_payload(
            kw_list=keywords,
            cat=0,
            timeframe=timeframe,
            geo=country,
            gprop="",
        )

    def interest_over_time(self, keywords: List[str], country: str, timeframe: str, language: str) -> Dict[str, Any]:
        client = self._client()
        try:
            self._build(client, keywords, country, timeframe, language)
            frame = client.interest_over_time()
        except Exception as error:  # noqa: BLE001 - provider exceptions are opaque
            raise self._wrap(error, "Google Trends interest request") from error
        if frame is None or frame.empty:
            return {"series": {}, "points": 0}
        series: Dict[str, List[Dict[str, Any]]] = {}
        for keyword in keywords:
            if keyword not in frame.columns:
                continue
            points = []
            for index, row in frame.iterrows():
                value = row.get(keyword)
                if value is None:
                    continue
                points.append({"date": index.isoformat(), "value": int(round(float(value)))})
            series[keyword] = points
        return {
            "series": series,
            "points": len(next(iter(series.values()), [])),
            "partial": bool(frame["isPartial"].iloc[-1]) if "isPartial" in frame.columns and len(frame) else False,
        }

    def interest_by_region(self, keywords: List[str], country: str, timeframe: str, language: str) -> Dict[str, Any]:
        client = self._client()
        try:
            self._build(client, keywords, country, timeframe, language)
            frame = client.interest_by_region(resolution="COUNTRY", inc_low_vol=True, inc_geo_code=True)
        except Exception as error:  # noqa: BLE001
            raise self._wrap(error, "Google Trends region request") from error
        if frame is None or frame.empty:
            return {"regions": []}
        rows = []
        for name, row in frame.iterrows():
            rows.append(
                {
                    "region": name,
                    "code": row.get("geoCode") if "geoCode" in frame.columns else None,
                    "value": row.get(keywords[0]),
                }
            )
        return {"regions": rows}

    def _related(self, client, widgets, action: str) -> Dict[str, Any]:
        """Safe parser for related queries/topics.

        PyTrends 4.9.2 raises IndexError when a section is empty (it only
        catches KeyError), and real keywords often have no rising bucket. We
        reuse its request plumbing but treat missing buckets as empty lists.
        """
        from pytrends.request import TrendReq

        result: Dict[str, Any] = {}
        try:
            for request_json in widgets:
                try:
                    keyword = request_json["request"]["restriction"]["complexKeywordsRestriction"]["keyword"][0]["value"]
                except (KeyError, IndexError):
                    keyword = ""
                payload = {
                    "req": json.dumps(request_json["request"]),
                    "token": request_json["token"],
                    "tz": self.timezone,
                }
                req_json = client._get_data(
                    url=TrendReq.RELATED_QUERIES_URL,
                    method=TrendReq.GET_METHOD,
                    trim_chars=5,
                    params=payload,
                )
                ranked = (req_json.get("default") or {}).get("rankedList") or []
                buckets: Dict[str, List[Dict[str, Any]]] = {}
                for index, kind in enumerate(("top", "rising")):
                    rows = ranked[index].get("rankedKeyword") if index < len(ranked) else None
                    buckets[kind] = rows or []
                result[keyword] = buckets
        except Exception as error:  # noqa: BLE001
            raise self._wrap(error, action) from error
        return {"related": result}

    def related_queries(self, keywords: List[str], country: str, timeframe: str, language: str) -> Dict[str, Any]:
        client = self._client()
        try:
            self._build(client, keywords, country, timeframe, language)
            widgets = client.related_queries_widget_list
        except Exception as error:  # noqa: BLE001
            raise self._wrap(error, "Google Trends related-query request") from error
        raw = self._related(client, widgets, "Google Trends related-query request")
        for keyword, buckets in raw["related"].items():
            raw["related"][keyword] = {
                "top": [
                    {"query": row.get("query"), "score": row.get("value")}
                    for row in buckets.get("top", [])
                    if row.get("query")
                ],
                "rising": [
                    {"query": row.get("query"), "score": row.get("value")}
                    for row in buckets.get("rising", [])
                    if row.get("query")
                ],
            }
        return raw

    def related_topics(self, keywords: List[str], country: str, timeframe: str, language: str) -> Dict[str, Any]:
        client = self._client()
        try:
            self._build(client, keywords, country, timeframe, language)
            widgets = client.related_topics_widget_list
        except Exception as error:  # noqa: BLE001
            raise self._wrap(error, "Google Trends related-topic request") from error
        raw = self._related(client, widgets, "Google Trends related-topic request")
        for keyword, buckets in raw["related"].items():
            raw["related"][keyword] = {
                "top": [
                    {"topic": row.get("title"), "topicId": row.get("mid"), "score": row.get("value")}
                    for row in buckets.get("top", [])
                    if row.get("title")
                ],
                "rising": [
                    {"topic": row.get("title"), "topicId": row.get("mid"), "score": row.get("value")}
                    for row in buckets.get("rising", [])
                    if row.get("title")
                ],
            }
        return raw

    def suggestions(self, keyword: str, country: str, language: str) -> Dict[str, Any]:
        client = self._client()
        try:
            rows = client.suggestions(keyword=keyword) or []
        except Exception as error:  # noqa: BLE001
            raise self._wrap(error, "Google Trends suggestion request") from error
        return {"suggestions": [{"title": row.get("title"), "type": row.get("type"), "topicId": row.get("mid")} for row in rows]}

    def trending_searches(self, country: str, language: str) -> Dict[str, Any]:
        pn = COUNTRY_TO_PN.get(country.upper())
        if not pn:
            raise ProviderError("Trending searches are not supported for this country.", 400, "unsupported_country")
        client = self._client()
        try:
            frame = client.trending_searches(pn=pn)
        except Exception as error:  # noqa: BLE001
            raise self._wrap(error, "Google Trends trending request") from error
        if frame is None or frame.empty:
            return {"trending": []}
        return {"trending": [{"title": str(row[0])} for _, row in frame.iterrows()]}
