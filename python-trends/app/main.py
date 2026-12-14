"""FastAPI entrypoint for the Google Trends microservice.

The Next.js server is the only intended caller. Every data endpoint requires the
shared `X-Trends-Key` header, enforces a sliding-window rate limit, caches
successful responses, and reports provider failures honestly instead of
returning placeholder data.
"""
import hashlib
import hmac
import logging
import time
from typing import Any, Dict, List

from fastapi import Depends, FastAPI, Header, Request
from fastapi.responses import JSONResponse

from .cache import TTLCache
from .config import settings
from .logging_config import configure_logging
from .providers import ProviderError, get_provider
from .rate_limit import SlidingWindowLimiter
from .schemas import CompareRequest, InterestRequest, KeywordRequest, RelatedRequest
from .utils.normalization import analysis_notice, normalize_regions, normalize_related, normalize_series, utc_now_iso

configure_logging()
logger = logging.getLogger("trends.api")

app = FastAPI(
    title="KeywordLab Trends Service",
    version="1.0.0",
    description="Google Trends collection service (PyTrends experimental / official endpoint).",
)

cache = TTLCache(default_ttl=settings.cache_ttl)
limiter = SlidingWindowLimiter(settings.rate_limit_per_minute)

SOURCE_LABELS = {
    "pytrends": "Google Trends via PyTrends (unofficial, experimental)",
    "serpapi": "Google Trends via SerpApi (commercial API)",
    "official": "Authorized Google Trends endpoint",
}


def require_key(x_trends_key: str | None = Header(default=None, alias="X-Trends-Key")) -> None:
    if not settings.api_key:
        raise ProviderError(
            "The Trends service has no TRENDS_API_KEY configured, so requests are refused.",
            503,
            "not_configured",
        )
    provided = (x_trends_key or "").encode("utf-8")
    expected = settings.api_key.encode("utf-8")
    if not hmac.compare_digest(hashlib.sha256(provided).digest(), hashlib.sha256(expected).digest()):
        raise ProviderError("Invalid X-Trends-Key.", 401, "unauthorized")


def rate_limit(request: Request) -> None:
    caller = request.client.host if request.client else "unknown"
    wait = limiter.check(caller)
    if wait > 0:
        raise ProviderError(
            f"Trends service rate limit reached; retry in {int(wait) + 1}s.",
            429,
            "rate_limited",
        )


@app.exception_handler(ProviderError)
async def provider_error_handler(_: Request, error: ProviderError) -> JSONResponse:
    logger.warning(
        "provider error",
        extra={"status": error.status, "provider": settings.provider},
    )
    return JSONResponse(
        status_code=error.status,
        content={
            "ok": False,
            "error": str(error),
            "kind": error.kind,
            "provider": settings.provider,
        },
    )


def envelope(endpoint: str, data: Dict[str, Any], started: float, cached: bool, provider_name: str) -> Dict[str, Any]:
    duration_ms = int((time.time() - started) * 1000)
    logger.info(
        "trends request served",
        extra={"endpoint": endpoint, "provider": provider_name, "duration_ms": duration_ms, "cached": cached},
    )
    return {
        "ok": True,
        "provider": provider_name,
        "source": SOURCE_LABELS.get(provider_name, provider_name),
        "cached": cached,
        "collected_at": utc_now_iso(),
        "notice": analysis_notice(provider_name, cached),
        "data": data,
    }


def cached_call(endpoint: str, payload: Dict[str, Any], producer) -> tuple[Dict[str, Any], bool, str]:
    provider = get_provider()
    key = TTLCache.make_key(provider.name, endpoint, payload)
    hit = cache.get(key)
    if hit is not None:
        return hit, True, provider.name
    result = producer(provider)
    cache.set(key, result)
    return result, False, provider.name


@app.get("/health")
def health() -> Dict[str, Any]:
    provider_name = settings.provider
    return {
        "ok": True,
        "service": "keywordlab-trends",
        "provider": provider_name,
        "source": SOURCE_LABELS.get(provider_name, provider_name),
        "experimental": provider_name == "pytrends",
        "configured": settings.configured,
        "serpapi_configured": bool(settings.serpapi_api_key),
        "official_endpoint_configured": bool(settings.official_endpoint),
        "cache_entries": cache.size(),
        "cache_ttl_seconds": settings.cache_ttl,
        "rate_limit_per_minute": settings.rate_limit_per_minute,
    }


@app.post("/interest", dependencies=[Depends(require_key), Depends(rate_limit)])
def interest(payload: InterestRequest) -> Dict[str, Any]:
    started = time.time()

    def produce(provider):
        raw = provider.interest_over_time(
            payload.keywords, payload.country, payload.timeframe, payload.language
        )
        series = {
            keyword: normalize_series(points)
            for keyword, points in (raw.get("series") or {}).items()
        }
        return {
            "keywords": payload.keywords,
            "country": payload.country,
            "timeframe": payload.timeframe,
            "partial": bool(raw.get("partial", False)),
            "series": series,
        }

    data, was_cached, provider_name = cached_call(
        "interest",
        {"keywords": payload.keywords, "country": payload.country, "timeframe": payload.timeframe, "language": payload.language},
        produce,
    )
    return envelope("interest", data, started, was_cached, provider_name)


@app.post("/compare", dependencies=[Depends(require_key), Depends(rate_limit)])
def compare(payload: CompareRequest) -> Dict[str, Any]:
    started = time.time()

    def produce(provider):
        raw = provider.interest_over_time(
            payload.keywords, payload.country, payload.timeframe, payload.language
        )
        series = {
            keyword: normalize_series(points)
            for keyword, points in (raw.get("series") or {}).items()
        }
        return {
            "keywords": payload.keywords,
            "country": payload.country,
            "timeframe": payload.timeframe,
            "partial": bool(raw.get("partial", False)),
            "series": series,
            "comparison": True,
        }

    data, was_cached, provider_name = cached_call(
        "compare",
        {"keywords": payload.keywords, "country": payload.country, "timeframe": payload.timeframe, "language": payload.language},
        produce,
    )
    return envelope("compare", data, started, was_cached, provider_name)


@app.post("/regions", dependencies=[Depends(require_key), Depends(rate_limit)])
def regions(payload: InterestRequest) -> Dict[str, Any]:
    started = time.time()
    primary = payload.keywords[0]

    def produce(provider):
        raw = provider.interest_by_region(
            payload.keywords, payload.country, payload.timeframe, payload.language
        )
        return {
            "keyword": primary,
            "keywords": payload.keywords,
            "country": payload.country,
            "timeframe": payload.timeframe,
            "regions": normalize_regions(raw.get("regions") or []),
        }

    data, was_cached, provider_name = cached_call(
        "regions",
        {"keywords": payload.keywords, "country": payload.country, "timeframe": payload.timeframe, "language": payload.language},
        produce,
    )
    return envelope("regions", data, started, was_cached, provider_name)


@app.post("/related-queries", dependencies=[Depends(require_key), Depends(rate_limit)])
def related_queries(payload: RelatedRequest) -> Dict[str, Any]:
    started = time.time()

    def produce(provider):
        raw = provider.related_queries(
            payload.keywords, payload.country, payload.timeframe, payload.language
        )
        related = {
            keyword: {
                kind: normalize_related(rows or [], kind)
                for kind, rows in (buckets or {}).items()
                if kind in ("top", "rising")
            }
            for keyword, buckets in (raw.get("related") or {}).items()
        }
        return {
            "keywords": payload.keywords,
            "country": payload.country,
            "timeframe": payload.timeframe,
            "related": related,
        }

    data, was_cached, provider_name = cached_call(
        "related-queries",
        {"keywords": payload.keywords, "country": payload.country, "timeframe": payload.timeframe, "language": payload.language},
        produce,
    )
    return envelope("related-queries", data, started, was_cached, provider_name)


@app.post("/related-topics", dependencies=[Depends(require_key), Depends(rate_limit)])
def related_topics(payload: RelatedRequest) -> Dict[str, Any]:
    started = time.time()

    def produce(provider):
        raw = provider.related_topics(
            payload.keywords, payload.country, payload.timeframe, payload.language
        )
        related = {
            keyword: {
                kind: normalize_related(rows or [], kind)
                for kind, rows in (buckets or {}).items()
                if kind in ("top", "rising")
            }
            for keyword, buckets in (raw.get("related") or {}).items()
        }
        return {
            "keywords": payload.keywords,
            "country": payload.country,
            "timeframe": payload.timeframe,
            "related": related,
        }

    data, was_cached, provider_name = cached_call(
        "related-topics",
        {"keywords": payload.keywords, "country": payload.country, "timeframe": payload.timeframe, "language": payload.language},
        produce,
    )
    return envelope("related-topics", data, started, was_cached, provider_name)


@app.post("/suggestions", dependencies=[Depends(require_key), Depends(rate_limit)])
def suggestions(payload: KeywordRequest) -> Dict[str, Any]:
    started = time.time()

    def produce(provider):
        raw = provider.suggestions(payload.keyword, payload.country, payload.language)
        cleaned: List[Dict[str, Any]] = []
        for row in raw.get("suggestions") or []:
            title = str(row.get("title") or "").strip()
            if not title:
                continue
            cleaned.append({"title": title, "type": row.get("type"), "topicId": row.get("topicId")})
        return {"keyword": payload.keyword, "country": payload.country, "suggestions": cleaned}

    data, was_cached, provider_name = cached_call(
        "suggestions",
        {"keyword": payload.keyword, "country": payload.country, "language": payload.language},
        produce,
    )
    return envelope("suggestions", data, started, was_cached, provider_name)


@app.get("/trending", dependencies=[Depends(require_key), Depends(rate_limit)])
def trending(country: str = "US", language: str = "en-US") -> Dict[str, Any]:
    started = time.time()
    code = str(country or "US").upper()

    def produce(provider):
        raw = provider.trending_searches(code, language)
        items = [{"title": str(row.get("title")).strip()} for row in raw.get("trending") or [] if row.get("title")]
        return {"country": code, "trending": items}

    data, was_cached, provider_name = cached_call(
        "trending", {"country": code, "language": language}, produce
    )
    return envelope("trending", data, started, was_cached, provider_name)


def run() -> None:  # pragma: no cover - entrypoint
    import uvicorn

    uvicorn.run("app.main:app", host=settings.host, port=settings.port, log_config=None)


if __name__ == "__main__":  # pragma: no cover
    run()
