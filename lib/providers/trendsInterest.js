const USER_AGENT = "KeywordLab/0.2 (local personal research tool; low-volume, cached)";
const BASE = "https://trends.google.com";

function parseTrendsBody(raw) {
  return JSON.parse(raw.replace(/^\)\]\}',\s*/, ""));
}

// Free alternative source: Google Trends interest over time (0-100 relative index).
// This is NOT search volume and must never be presented as such.
export async function fetchInterestOverTime({ term, country, language = "en", baseUrl = BASE, timeoutMs = 8000 }) {
  try {
    const exploreResponse = await fetch(`${baseUrl}/trends/api/explore?hl=${encodeURIComponent(language)}-US&tz=0`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": USER_AGENT },
      body: JSON.stringify({
        comparisonItem: [{ keyword: term, geo: country, time: "today 12-m" }],
        category: 0,
        property: "",
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!exploreResponse.ok) {
      return { ok: false, status: exploreResponse.status, error: `explore HTTP ${exploreResponse.status}` };
    }
    const explore = parseTrendsBody(await exploreResponse.text());
    const widget = (explore.widgets || []).find((item) => item.type === "TIMESERIES");
    if (!widget) {
      return { ok: false, status: exploreResponse.status, error: "no timeseries widget" };
    }
    const reqPayload = {
      locale: `${language}-US`,
      comparisonItem: [{ keyword: term, geo: country, time: "today 12-m" }],
      time: "today 12-m",
      requestId: widget.requestId,
    };
    const timelineResponse = await fetch(
      `${baseUrl}/trends/api/widgetdata/multiline?hl=${encodeURIComponent(language)}-US&tz=0&req=${encodeURIComponent(JSON.stringify(reqPayload))}&token=${encodeURIComponent(widget.token)}`,
      { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(timeoutMs) },
    );
    if (!timelineResponse.ok) {
      return { ok: false, status: timelineResponse.status, error: `timeline HTTP ${timelineResponse.status}` };
    }
    const timeline = parseTrendsBody(await timelineResponse.text());
    const points = (timeline.default?.timelineData || [])
      .map((entry) => ({
        date: entry.formattedTime || new Date(Number(entry.time) * 1000).toISOString(),
        value: Array.isArray(entry.value) ? Number(entry.value[0]) : Number(entry.value),
      }))
      .filter((point) => Number.isFinite(point.value));
    if (points.length === 0) {
      return { ok: false, status: timelineResponse.status, error: "no interest data returned" };
    }
    const avg = points.reduce((sum, point) => sum + point.value, 0) / points.length;
    return { ok: true, status: timelineResponse.status, interest: { avg: Math.round(avg * 10) / 10, series: points } };
  } catch (error) {
    const reason = error?.name === "TimeoutError" || error?.name === "AbortError" ? "timeout" : String(error?.message || error);
    return { ok: false, status: 0, error: reason };
  }
}
