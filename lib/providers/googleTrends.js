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

export async function collectTrends({ seed, country, language = "en", timeoutMs = 8000, baseUrl = BASE }) {
  // Warm-up + explore + related = three HTTP requests per collection.
  const budget = consumeProviderBudget("google_trends", { cost: 3 });
  if (!budget.ok) {
    return { ok: false, status: 429, terms: [], error: providerBudgetMessage("google_trends", budget) };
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
    // Widget metadata changed from type "RELATED_QUERIES" to id-based matching.
    const widget = (explore.widgets || []).find((item) => item.id === "RELATED_QUERIES") ||
      (explore.widgets || []).find((item) => item.type === "fe_related_searches");
    if (!widget) {
      return { ok: false, status: exploreResponse.status, terms: [], error: "no related-queries widget" };
    }
    const { Cookie, "User-Agent": userAgent } = headers;
    const relatedResponse = await fetch(
      `${baseUrl}/trends/api/widgetdata/relatedsearches?hl=${encodeURIComponent(language)}-US&tz=0&req=${encodeURIComponent(JSON.stringify(widget.request))}&token=${encodeURIComponent(widget.token)}`,
      { headers: { "User-Agent": userAgent, ...(Cookie ? { Cookie } : {}) }, signal: AbortSignal.timeout(timeoutMs) },
    );
    if (!relatedResponse.ok) {
      return { ok: false, status: relatedResponse.status, terms: [], error: `related HTTP ${relatedResponse.status}` };
    }
    const related = parseTrendsBody(await relatedResponse.text());
    const terms = [];
    // New shape: default.rankedList is [{ rankedKeyword: [...] }, ...] (TOP then RISING).
    const groups = Array.isArray(related.default?.rankedList)
      ? related.default.rankedList
      : related.default?.rankedData
        ? [{ rankedKeyword: related.default.rankedData }]
        : [];
    for (const group of groups) {
      for (const entry of group?.rankedKeyword || []) {
        if (entry?.query) terms.push({ term: String(entry.query), kind: entry.hasData ? "trends_top" : "trends_rising" });
      }
    }
    return { ok: true, status: relatedResponse.status, terms };
  } catch (error) {
    const reason = error?.name === "TimeoutError" || error?.name === "AbortError" ? "timeout" : String(error?.message || error);
    return { ok: false, status: 0, terms: [], error: reason };
  }
}
