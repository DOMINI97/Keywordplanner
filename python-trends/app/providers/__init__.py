"""Provider factory.

`TRENDS_PROVIDER` selects the backend. We never silently fall back to PyTrends
when an official provider is requested and missing: the failure is reported so
the caller knows the data source is not what was configured.
"""
from ..config import settings
from .base import ProviderError, TrendsProvider
from .official_provider import OfficialTrendsProvider
from .pytrends_provider import PyTrendsProvider
from .serpapi_provider import SerpApiProvider


def get_provider(name: str | None = None) -> TrendsProvider:
    selected = (name or settings.provider or "pytrends").strip().lower()
    if selected == "official":
        return OfficialTrendsProvider()
    if selected in ("serpapi", "serp"):
        return SerpApiProvider(
            endpoint=settings.serpapi_endpoint,
            api_key=settings.serpapi_api_key,
            timeout=settings.serpapi_timeout,
        )
    if selected == "pytrends":
        return PyTrendsProvider(
            language=settings.language,
            timezone=settings.timezone,
            timeout=settings.request_timeout,
        )
    raise ProviderError(
        f"Unknown TRENDS_PROVIDER '{selected}'. Use 'serpapi', 'pytrends' or 'official'.",
        500,
        "misconfigured",
    )


__all__ = ["get_provider", "TrendsProvider", "ProviderError"]
