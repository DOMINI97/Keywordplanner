"""Official Trends provider.

Google does not publish a public Google Trends API. Without an explicitly
configured, authorized endpoint this provider reports `not_configured` rather
than pretending a request succeeded.
"""
import time
from typing import Any, Dict, List

import requests

from ..config import settings
from .base import ProviderError, TrendsProvider


class OfficialTrendsProvider(TrendsProvider):
    name = "official"
    experimental = False

    def _require(self):
        if not settings.official_endpoint:
            raise ProviderError(
                "No official Google Trends API is publicly available. Configure TRENDS_OFFICIAL_ENDPOINT with an authorized endpoint, or use TRENDS_PROVIDER=pytrends (experimental).",
                503,
                "not_configured",
            )

    def _post(self, path: str, payload: Dict[str, Any]) -> Dict[str, Any]:
        self._require()
        url = settings.official_endpoint.rstrip("/") + path
        headers = {"Accept": "application/json"}
        if settings.official_api_key:
            headers["Authorization"] = f"Bearer {settings.official_api_key}"
        last_error = None
        for attempt in range(3):
            try:
                response = requests.post(url, json=payload, headers=headers, timeout=settings.request_timeout)
            except requests.RequestException as error:
                last_error = error
                if attempt < 2:
                    time.sleep(2 ** attempt)
                    continue
                raise ProviderError(f"Official Trends endpoint unreachable: {type(error).__name__}.", 502, "network") from error
            if response.status_code == 429 or response.status_code >= 500:
                last_error = f"HTTP {response.status_code}"
                if attempt < 2:
                    retry_after = min(float(response.headers.get("Retry-After", 2 ** attempt) or 2 ** attempt), 30)
                    time.sleep(max(retry_after, 2 ** attempt))
                    continue
            if response.status_code >= 400:
                raise ProviderError(
                    f"Official Trends endpoint returned HTTP {response.status_code}.",
                    response.status_code if response.status_code < 500 else 502,
                    "http",
                )
            break
        else:  # pragma: no cover - loop always breaks or raises
            raise ProviderError(f"Official Trends endpoint failed after retries ({last_error}).", 502, "http")
        try:
            return response.json()
        except ValueError as error:
            raise ProviderError("Official Trends endpoint returned a non-JSON body.", 502, "invalid_body") from error

    def interest_over_time(self, keywords: List[str], country: str, timeframe: str, language: str) -> Dict[str, Any]:
        return self._post("/interest", {"keywords": keywords, "country": country, "timeframe": timeframe, "language": language})

    def interest_by_region(self, keywords: List[str], country: str, timeframe: str, language: str) -> Dict[str, Any]:
        return self._post("/regions", {"keywords": keywords, "country": country, "timeframe": timeframe, "language": language})

    def related_queries(self, keywords: List[str], country: str, timeframe: str, language: str) -> Dict[str, Any]:
        return self._post("/related-queries", {"keywords": keywords, "country": country, "timeframe": timeframe, "language": language})

    def related_topics(self, keywords: List[str], country: str, timeframe: str, language: str) -> Dict[str, Any]:
        return self._post("/related-topics", {"keywords": keywords, "country": country, "timeframe": timeframe, "language": language})

    def suggestions(self, keyword: str, country: str, language: str) -> Dict[str, Any]:
        return self._post("/suggestions", {"keyword": keyword, "country": country, "language": language})

    def trending_searches(self, country: str, language: str) -> Dict[str, Any]:
        return self._post("/trending", {"country": country, "language": language})
