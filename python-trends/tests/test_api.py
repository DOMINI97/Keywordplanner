"""Tests for the Trends microservice. No network calls: providers are faked."""
import pytest
from fastapi.testclient import TestClient

from app import main
from app.cache import TTLCache
from app.config import settings
from app.providers import ProviderError, get_provider
from app.providers.base import TrendsProvider

API_KEY = "test-trends-key"


class FakeProvider(TrendsProvider):
    name = "pytrends"

    def __init__(self):
        self.calls = 0
        self.fail = None

    def _maybe_fail(self):
        if self.fail:
            raise self.fail

    def interest_over_time(self, keywords, country, timeframe, language):
        self.calls += 1
        self._maybe_fail()
        return {
            "series": {
                keyword: [
                    {"date": "2026-01-01", "value": 120},
                    {"date": "2026-02-01", "value": -5},
                    {"date": "2026-03-01", "value": 43.6},
                ]
                for keyword in keywords
            },
            "partial": False,
        }

    def interest_by_region(self, keywords, country, timeframe, language):
        self._maybe_fail()
        return {
            "regions": [
                {"region": "California", "code": "US-CA", "value": 40},
                {"region": "Texas", "code": "US-TX", "value": 100},
            ]
        }

    def related_queries(self, keywords, country, timeframe, language):
        self._maybe_fail()
        return {
            "related": {
                keywords[0]: {
                    "top": [{"query": "running shoes", "score": 100}],
                    "rising": [{"query": "trail runners", "score": 3200}],
                }
            }
        }

    def related_topics(self, keywords, country, timeframe, language):
        self._maybe_fail()
        return {
            "related": {
                keywords[0]: {
                    "top": [{"topic": "Running", "topicId": "/m/06ntj", "score": 100}],
                    "rising": [],
                }
            }
        }

    def suggestions(self, keyword, country, language):
        self._maybe_fail()
        return {"suggestions": [{"title": "running shoes", "type": "Topic"}, {"title": "  ", "type": "Topic"}]}

    def trending_searches(self, country, language):
        self._maybe_fail()
        return {"trending": [{"title": "election"}, {"title": ""}]}


@pytest.fixture(autouse=True)
def setup(monkeypatch):
    settings.api_key = API_KEY
    main.cache.clear()
    main.limiter.reset()
    fake = FakeProvider()
    monkeypatch.setattr(main, "get_provider", lambda name=None: fake)
    yield fake


@pytest.fixture
def client():
    return TestClient(main.app)


def auth():
    return {"X-Trends-Key": API_KEY}


def test_health_is_public_and_never_leaks_the_key(client):
    response = client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["ok"] is True
    assert body["configured"] is True
    assert API_KEY not in response.text


def test_interest_requires_key(client):
    response = client.post("/interest", json={"keywords": ["running shoes"]})
    assert response.status_code == 401
    body = response.json()
    assert body["ok"] is False
    assert "data" not in body


def test_interest_normalizes_scores_and_caches(client, setup):
    first = client.post("/interest", json={"keywords": ["Running Shoes"], "country": "us"}, headers=auth())
    assert first.status_code == 200
    body = first.json()
    assert body["ok"] is True
    assert body["cached"] is False
    assert "not search volume" in body["notice"]
    series = body["data"]["series"]["running shoes"]
    assert [point["value"] for point in series] == [100, 0, 44]
    assert body["data"]["keywords"] == ["running shoes"]

    second = client.post("/interest", json={"keywords": ["Running Shoes"], "country": "us"}, headers=auth())
    assert second.status_code == 200
    assert second.json()["cached"] is True
    assert setup.calls == 1


def test_interest_rejects_duplicate_and_unsupported_country(client):
    duplicate = client.post("/interest", json={"keywords": ["a b", "A B"]}, headers=auth())
    assert duplicate.status_code == 422
    unsupported = client.post("/interest", json={"keywords": ["running shoes"], "country": "ZZ"}, headers=auth())
    assert unsupported.status_code == 422


def test_compare_requires_two_keywords(client):
    response = client.post("/compare", json={"keywords": ["one term"]}, headers=auth())
    assert response.status_code == 422
    ok = client.post("/compare", json={"keywords": ["one term", "two term"]}, headers=auth())
    assert ok.status_code == 200
    assert ok.json()["data"]["comparison"] is True


def test_regions_are_clamped_and_sorted(client):
    response = client.post("/regions", json={"keywords": ["running shoes"]}, headers=auth())
    assert response.status_code == 200
    regions = response.json()["data"]["regions"]
    assert [region["regionName"] for region in regions] == ["Texas", "California"]


def test_related_queries_and_topics_are_labelled(client):
    queries = client.post("/related-queries", json={"keywords": ["running shoes"]}, headers=auth())
    assert queries.status_code == 200
    rising = queries.json()["data"]["related"]["running shoes"]["rising"][0]
    assert rising["label"] == "trail runners"
    assert rising["type"] == "RISING"

    topics = client.post("/related-topics", json={"keywords": ["running shoes"]}, headers=auth())
    assert topics.status_code == 200
    topic = topics.json()["data"]["related"]["running shoes"]["top"][0]
    assert topic["label"] == "Running"
    assert topic["topicId"] == "/m/06ntj"


def test_suggestions_drop_empty_titles(client):
    response = client.post("/suggestions", json={"keyword": "running shoes"}, headers=auth())
    assert response.status_code == 200
    assert response.json()["data"]["suggestions"] == [
        {"title": "running shoes", "type": "Topic", "topicId": None}
    ]


def test_trending_drops_empty_titles(client):
    response = client.get("/trending?country=us", headers=auth())
    assert response.status_code == 200
    assert response.json()["data"]["trending"] == [{"title": "election"}]


def test_provider_failure_is_reported_honestly(client, setup):
    setup.fail = ProviderError("Google Trends request failed: too many requests", 503, "unavailable")
    response = client.post("/interest", json={"keywords": ["running shoes"]}, headers=auth())
    assert response.status_code == 503
    body = response.json()
    assert body["ok"] is False
    assert body["kind"] == "unavailable"
    assert "data" not in body


def test_rate_limit_returns_429(client):
    main.limiter.limit = 2
    main.limiter._hits.clear()
    assert client.post("/suggestions", json={"keyword": "a b"}, headers=auth()).status_code == 200
    assert client.post("/suggestions", json={"keyword": "a c"}, headers=auth()).status_code == 200
    blocked = client.post("/suggestions", json={"keyword": "a d"}, headers=auth())
    assert blocked.status_code == 429
    assert blocked.json()["kind"] == "rate_limited"


def test_unknown_provider_is_misconfigured(monkeypatch):
    monkeypatch.setattr(settings, "provider", "bogus")
    with pytest.raises(ProviderError) as error:
        get_provider()
    assert error.value.kind == "misconfigured"


def test_official_provider_without_endpoint_is_not_configured(monkeypatch):
    monkeypatch.setattr(settings, "provider", "official")
    monkeypatch.setattr(settings, "official_endpoint", "")
    provider = get_provider()
    with pytest.raises(ProviderError) as error:
        provider.interest_over_time(["running shoes"], "US", "today 12-m", "en-US")
    assert error.value.kind == "not_configured"


def test_cache_expires_entries():
    cache = TTLCache(default_ttl=0)
    cache.set("key", {"value": 1})
    cache._store["key"] = (0, {"value": 1})
    assert cache.get("key") is None
    cache.set("key", {"value": 2}, ttl=60)
    assert cache.get("key") == {"value": 2}


class FakeTrendsClient:
    """Minimal stand-in for pytrends.TrendReq used by the safe related parser."""

    def __init__(self, payload):
        self.payload = payload
        self.timezone = 300

    def _get_data(self, **_kwargs):
        return self.payload


def test_related_parser_treats_empty_buckets_as_empty_lists():
    from app.providers.pytrends_provider import PyTrendsProvider

    provider = PyTrendsProvider()
    widgets = [{"request": {"restriction": {"complexKeywordsRestriction": {"keyword": [{"value": "bitcoin"}]}}}, "token": "t"}]

    empty = provider._related(FakeTrendsClient({"default": {"rankedList": []}}), widgets, "test")
    assert empty == {"related": {"bitcoin": {"top": [], "rising": []}}}

    both = provider._related(
        FakeTrendsClient(
            {
                "default": {
                    "rankedList": [
                        {"rankedKeyword": [{"query": "btc", "score": 100}]},
                        {"rankedKeyword": [{"query": "bitcoin etf", "score": 4500}]},
                    ]
                }
            }
        ),
        widgets,
        "test",
    )
    assert [row["query"] for row in both["related"]["bitcoin"]["top"]] == ["btc"]


def test_provider_errors_are_concise_and_do_not_echo_urls():
    from app.providers.pytrends_provider import PyTrendsProvider

    provider = PyTrendsProvider()
    limited = provider._wrap(RuntimeError("ResponseError('too many 429 error responses') https://trends.google.com/sorry"), "x")
    assert limited.kind == "rate_limited"
    assert "429" in str(limited)
    assert "trends.google.com" not in str(limited)
    other = provider._wrap(RuntimeError("boom"), "Interest request")
    assert other.kind == "provider_error"
    assert "boom" not in str(other)


def test_regions_omit_zero_interest_rows():
    from app.utils.normalization import normalize_regions

    regions = normalize_regions(
        [
            {"region": "Texas", "code": "US-TX", "value": 100},
            {"region": "Nowhere", "code": "US-XX", "value": 0},
            {"region": "Broken", "code": None, "value": None},
        ]
    )
    assert regions == [{"regionName": "Texas", "regionCode": "US-TX", "interestScore": 100}]


class _FakeResponse:
    def __init__(self, body, status=200, headers=None):
        self._body = body
        self.status_code = status
        self.headers = headers or {}

    def json(self):
        if isinstance(self._body, Exception):
            raise self._body
        return self._body


def test_serpapi_provider_parses_google_trends_payloads(monkeypatch):
    from app.providers.serpapi_provider import SerpApiProvider

    seen = []

    def fake_get(url, params=None, timeout=None):
        seen.append(params)
        data_type = params.get("data_type")
        engine = params.get("engine")
        if engine == "google_trends" and data_type == "TIMESERIES":
            return _FakeResponse(
                {
                    "interest_over_time": {
                        "timeline_data": [
                            {
                                "timestamp": "1764547200",
                                "values": [
                                    {"query": "coffee", "value": "80", "extracted_value": 80},
                                    {"query": "tea", "value": "58", "extracted_value": 58},
                                ],
                            }
                        ]
                    }
                }
            )
        if engine == "google_trends" and data_type == "GEO_MAP_0":
            return _FakeResponse(
                {"interest_by_region": [{"geo": "US-WY", "location": "Wyoming", "extracted_value": 100}]}
            )
        if engine == "google_trends" and data_type == "RELATED_QUERIES":
            return _FakeResponse(
                {
                    "related_queries": {
                        "top": [{"query": "coffee shop", "value": "100", "extracted_value": 100}],
                        "rising": [{"query": "usagi coffee", "value": "Breakout", "extracted_value": 8700}],
                    }
                }
            )
        if engine == "google_trends" and data_type == "RELATED_TOPICS":
            return _FakeResponse(
                {
                    "related_topics": {
                        "top": [
                            {
                                "topic": {"value": "/m/02mjmr", "title": "Coffee", "type": "Food"},
                                "extracted_value": 100,
                            }
                        ]
                    }
                }
            )
        if engine == "google_trends_trending_now":
            return _FakeResponse({"trending_searches": [{"query": "warren buffett"}, {"query": ""}]})
        if engine == "google_autocomplete":
            return _FakeResponse(
                {"suggestions": [{"value": "coffee near me", "type": "QUERY"}, {"value": ""}]}
            )
        raise AssertionError(f"unexpected params: {params}")

    monkeypatch.setattr("app.providers.serpapi_provider.requests.get", fake_get)
    provider = SerpApiProvider(endpoint="https://serpapi.com/search.json", api_key="k")

    interest = provider.interest_over_time(["coffee", "tea"], "US", "today 12-m", "en-US")
    assert interest["series"]["coffee"][0]["value"] == 80
    assert interest["points"] == 1

    regions = provider.interest_by_region(["coffee"], "US", "today 12-m", "en-US")
    assert regions["regions"] == [{"region": "Wyoming", "code": "US-WY", "value": 100}]
    region_call = next(item for item in seen if item.get("data_type") == "GEO_MAP_0")
    assert "region" not in region_call

    queries = provider.related_queries(["coffee"], "US", "today 12-m", "en-US")
    assert queries["related"]["coffee"]["rising"][0] == {"query": "usagi coffee", "score": 8700.0, "topicId": None}

    topics = provider.related_topics(["coffee"], "US", "today 12-m", "en-US")
    assert topics["related"]["coffee"]["top"][0] == {"topic": "Coffee", "score": 100.0, "topicId": "/m/02mjmr"}

    trending = provider.trending_searches("US", "en-US")
    assert trending["trending"] == [{"title": "warren buffett"}]

    suggestions = provider.suggestions("coffee", "US", "en-US")
    assert suggestions["suggestions"][0]["title"] == "coffee near me"
    assert suggestions["suggestions"][0]["type"] == "QUERY"


def test_serpapi_provider_requires_key_and_surfaces_auth_failure(monkeypatch):
    from app.providers.serpapi_provider import SerpApiProvider

    unconfigured = SerpApiProvider(endpoint="https://serpapi.com/search.json", api_key="")
    with pytest.raises(ProviderError) as error:
        unconfigured.interest_over_time(["coffee"], "US", "today 12-m", "en-US")
    assert error.value.kind == "not_configured"

    monkeypatch.setattr(
        "app.providers.serpapi_provider.requests.get",
        lambda *args, **kwargs: _FakeResponse({"error": "Invalid API key"}, status=401),
    )
    provider = SerpApiProvider(endpoint="https://serpapi.com/search.json", api_key="bad")
    with pytest.raises(ProviderError) as error:
        provider.interest_over_time(["coffee"], "US", "today 12-m", "en-US")
    assert error.value.kind == "not_configured"


def test_serpapi_provider_returns_empty_for_no_results(monkeypatch):
    from app.providers.serpapi_provider import SerpApiProvider

    monkeypatch.setattr(
        "app.providers.serpapi_provider.requests.get",
        lambda *args, **kwargs: _FakeResponse({"error": "Google Trends didn't return any results"}),
    )
    provider = SerpApiProvider(endpoint="https://serpapi.com/search.json", api_key="k")
    assert provider.related_topics(["coffee"], "US", "today 12-m", "en-US") == {
        "related": {"coffee": {"top": [], "rising": []}}
    }


def test_serpapi_is_selectable_and_health_reports_it(monkeypatch):
    monkeypatch.setattr(settings, "provider", "serpapi")
    monkeypatch.setattr(settings, "serpapi_api_key", "k")
    provider = get_provider()
    assert provider.name == "serpapi"

    client = TestClient(main.app)
    body = client.get("/health").json()
    assert body["provider"] == "serpapi"
    assert body["serpapi_configured"] is True
    assert body["experimental"] is False
