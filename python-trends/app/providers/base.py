"""Provider contract for Google Trends data sources."""
from typing import Any, Dict, List


class ProviderError(RuntimeError):
    """Raised when a provider cannot return trustworthy data."""

    def __init__(self, message: str, status: int = 502, kind: str = "provider_error"):
        super().__init__(message)
        self.status = status
        self.kind = kind


class TrendsProvider:
    name = "base"
    experimental = True

    def interest_over_time(self, keywords: List[str], country: str, timeframe: str, language: str) -> Dict[str, Any]:
        raise NotImplementedError

    def interest_by_region(self, keywords: List[str], country: str, timeframe: str, language: str) -> Dict[str, Any]:
        raise NotImplementedError

    def related_queries(self, keywords: List[str], country: str, timeframe: str, language: str) -> Dict[str, Any]:
        raise NotImplementedError

    def related_topics(self, keywords: List[str], country: str, timeframe: str, language: str) -> Dict[str, Any]:
        raise NotImplementedError

    def suggestions(self, keyword: str, country: str, language: str) -> Dict[str, Any]:
        raise NotImplementedError

    def trending_searches(self, country: str, language: str) -> Dict[str, Any]:
        raise NotImplementedError
