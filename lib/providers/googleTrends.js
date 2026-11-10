const USER_AGENT = "KeywordLab/0.2 (local personal research tool; low-volume, cached)";
const BASE = "https://trends.google.com";

function parseTrendsBody(raw) {
  return JSON.parse(raw.replace(/^\)\]\}',\s*/, ""));
}

export async function collectTrends({ seed, country, language = "en", timeoutMs = 8000, baseUrl = BASE }) {
  try {
    const exploreResponse = await fetch(`${baseUrl}/trends/api/explore?hl=${encodeURIComponent(language)}-US&tz=0`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": USER_AGENT },
      body: JSON.stringify({
        comparisonItem: [{ keyword: seed, geo: country, time: "today 12-m" }],
        category: 0,
        property: "",
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!exploreResponse.ok) {
      return { ok: false, status: exploreResponse.status, terms: [], error: `explore HTTP ${exploreResponse.status}` };
    }
    const explore = parseTrendsBody(await exploreResponse.text());
    const widget = (explore.widgets || []).find((item) => item.type === "RELATED_QUERIES");
    if (!widget) {
      return { ok: false, status: exploreResponse.status, terms: [], error: "no related-queries widget" };
    }
    const reqPayload = {
      restriction: {
        geo: { country, region: "" },
        time: "today 12-m",
        originalTimeRangeForExploreUrl: "today 12-m",
        complexKeywordsRestriction: [{ keyword: { type: "UNIVERSAL", value: seed } }],
        canonicalCountry: country,
      },
      keywordType: "UNIVERSAL",
      metric: ["TOP", "RISING"],
      trendinessSetting: "TOP",
      time: "today 12-m",
      requestId: widget.requestId,
    };
    const relatedResponse = await fetch(
      `${baseUrl}/trends/api/widgetdata/relatedsearches?hl=${encodeURIComponent(language)}-US&tz=0&req=${encodeURIComponent(JSON.stringify(reqPayload))}&token=${encodeURIComponent(widget.token)}`,
      { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(timeoutMs) },
    );
    if (!relatedResponse.ok) {
      return { ok: false, status: relatedResponse.status, terms: [], error: `related HTTP ${relatedResponse.status}` };
    }
    const related = parseTrendsBody(await relatedResponse.text());
    const terms = [];
    for (const entry of related.default?.rankedData || []) {
      if (entry?.query) terms.push({ term: String(entry.query), kind: entry.hasData ? "trends_top" : "trends_rising" });
    }
    return { ok: true, status: relatedResponse.status, terms };
  } catch (error) {
    const reason = error?.name === "TimeoutError" || error?.name === "AbortError" ? "timeout" : String(error?.message || error);
    return { ok: false, status: 0, terms: [], error: reason };
  }
}
