import os
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent.parent / ".env")


def _int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, default))
    except (TypeError, ValueError):
        return default


class Settings:
    api_key: str = os.getenv("TRENDS_API_KEY", "")
    provider: str = os.getenv("TRENDS_PROVIDER", "pytrends").strip().lower()
    language: str = os.getenv("TRENDS_LANGUAGE", "en-US")
    timezone: int = _int("TRENDS_TIMEZONE", 300)
    cache_ttl: int = _int("TRENDS_CACHE_TTL", 3600)
    host: str = os.getenv("TRENDS_HOST", "127.0.0.1")
    port: int = _int("TRENDS_PORT", 8001)
    official_endpoint: str = os.getenv("TRENDS_OFFICIAL_ENDPOINT", "").strip()
    official_api_key: str = os.getenv("TRENDS_OFFICIAL_API_KEY", "").strip()
    # SerpApi is a documented, commercial Google Trends endpoint. It uses the
    # same credentials as the app's optional SERP provider so one key serves both.
    serpapi_endpoint: str = os.getenv("SERP_EXTERNAL_ENDPOINT", "https://serpapi.com/search.json").strip()
    serpapi_api_key: str = os.getenv("SERP_EXTERNAL_API_KEY", "").strip()
    serpapi_timeout: int = _int("TRENDS_SERPAPI_TIMEOUT", 60)
    request_timeout: int = _int("TRENDS_REQUEST_TIMEOUT", 20)
    rate_limit_per_minute: int = _int("TRENDS_RATE_LIMIT_PER_MINUTE", 30)

    @property
    def configured(self) -> bool:
        return bool(self.api_key)


settings = Settings()
