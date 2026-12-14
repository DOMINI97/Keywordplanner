// Google Trends requires a browser-like session: cold POSTs to the explore
// endpoint receive HTTP 429, while reusing cookies from a warm-up GET works.
import { consumeProviderBudget, providerBudgetMessage } from "../providerBudget";

const USER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36";
const BASE = "https://trends.google.com";

async function warmUpSession({ country, baseUrl, timeoutMs }) {
  try {
    const warm = await fetch(`${baseUrl}/trends/explore?geo=${encodeURIComponent(country)}`, {
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(timeoutMs),
    });
    return warm.headers.getSetCookie?.() || [];
  } catch {
    return [];
  }
}

function cookieHeader(cookies) {
  return cookies
    .map((entry) => entry.split(";")[0])
    .filter(Boolean)
    .join("; ");
}

function parseTrendsBody(raw) {
  return JSON.parse(raw.replace(/^\)\]\}',?\s*/, ""));
}

// Free alternative source: Google Trends interest over time (0-100 relative index).
// This is NOT search volume and must never be presented as such.
export async function fetchInterestOverTime({ term, country, language = "en", baseUrl = BASE, timeoutMs = 8000 }) {
  // Warm-up + explore + timeline = three HTTP requests per term.
  const budget = consumeProviderBudget("google_trends", { cost: 3 });
  if (!budget.ok) {
    return { ok: false, status: 429, error: providerBudgetMessage("google_trends", budget) };
  }
  try {
    const cookies = await warmUpSession({ country, baseUrl, timeoutMs });
    const headers = {
      "Content-Type": "application/json",
      "User-Agent": USER_AGENT,
      ...(cookies.length > 0 ? { Cookie: cookieHeader(cookies) } : {}),
    };
    const exploreResponse = await fetch(`${baseUrl}/trends/api/explore?hl=${encodeURIComponent(language)}-US&tz=0`, {
      method: "POST",
      headers,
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
    // Widget metadata changed from type "TIMESERIES" to id-based matching.
    const widget = (explore.widgets || []).find((item) => item.id === "TIMESERIES") ||
      (explore.widgets || []).find((item) => item.type === "fe_line_chart");
    if (!widget) {
      return { ok: false, status: exploreResponse.status, error: "no timeseries widget" };
    }
    const { Cookie, "User-Agent": userAgent } = headers;
    const timelineResponse = await fetch(
      `${baseUrl}/trends/api/widgetdata/multiline?hl=${encodeURIComponent(language)}-US&tz=0&req=${encodeURIComponent(JSON.stringify(widget.request))}&token=${encodeURIComponent(widget.token)}`,
      { headers: { "User-Agent": userAgent, ...(Cookie ? { Cookie } : {}) }, signal: AbortSignal.timeout(timeoutMs) },
    );
    if (!timelineResponse.ok) {
      return { ok: false, status: timelineResponse.status, error: `timeline HTTP ${timelineResponse.status}` };
    }
    const timeline = parseTrendsBody(await timelineResponse.text());
    const points = (timeline.default?.timelineData || [])
      .map((entry) => ({
        date: new Date(Number(entry.time) * 1000).toISOString(),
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
