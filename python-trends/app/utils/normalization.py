"""Response normalization helpers shared by providers."""
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def clamp_score(value: Any) -> Optional[int]:
    try:
        number = int(round(float(value)))
    except (TypeError, ValueError):
        return None
    return max(0, min(100, number))


def normalize_series(points: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    series = []
    for point in points:
        score = clamp_score(point.get("value"))
        if score is None:
            continue
        series.append({"date": str(point.get("date")), "value": score})
    return series


def normalize_regions(rows: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Clamp region scores and drop rows with no reported interest.

    Google returns 0 for regions below its reporting threshold. Persisting those
    zeros as if they were measured scores is misleading, so they are omitted
    rather than charted alongside real values.
    """
    regions = []
    for row in rows:
        score = clamp_score(row.get("value"))
        if score is None or score <= 0:
            continue
        regions.append(
            {
                "regionName": str(row.get("region") or "").strip(),
                "regionCode": (str(row.get("code")).strip() if row.get("code") else None),
                "interestScore": score,
            }
        )
    return sorted(regions, key=lambda item: item["interestScore"], reverse=True)


def normalize_related(rows: List[Dict[str, Any]], kind: str) -> List[Dict[str, Any]]:
    items = []
    for row in rows:
        label = str(row.get("query") or row.get("topic") or "").strip()
        if not label:
            continue
        score = row.get("score")
        try:
            score = float(score) if score is not None else None
        except (TypeError, ValueError):
            score = None
        items.append({"label": label, "type": kind.upper(), "score": score, "topicId": row.get("topicId")})
    return items


def analysis_notice(provider: str, cached: bool) -> str:
    base = (
        "Google Trends scores are relative indices from 0 to 100, normalized per request; "
        "they are not search volume and must not be compared across separately normalized requests."
    )
    suffix = " Served from a local cache." if cached else ""
    if provider == "pytrends":
        return (
            "Data collected with PyTrends, an unofficial Google Trends client. Availability can change without notice."
            + suffix
            + " "
            + base
        )
    if provider == "serpapi":
        return (
            "Data collected from Google Trends through SerpApi, a documented commercial API. "
            "Google's own relative indices are unchanged."
            + suffix
            + " "
            + base
        )
    return "Data collected from an authorized official Trends endpoint." + suffix + " " + base
