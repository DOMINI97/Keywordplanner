import { callTrendsService } from "../trendsService";
import { trendsLanguage } from "../trendsMarkets";
import { fetchInterestOverTime } from "./trendsInterest";

const METRICS_TIMEFRAME = "today 12-m";

// Metrics prefer the configured Trends service: it uses SerpApi when
// TRENDS_PROVIDER=serpapi, which is reliable, while the free direct scraper is
// regularly rate-limited (HTTP 429). If the service is unavailable or returns
// no series, fall back to the free provider rather than leaving a gap.
export async function fetchInterestForMetrics({ term, country, language = "en" }) {
  try {
    const response = await callTrendsService("/interest", {
      body: {
        keywords: [term],
        country,
        timeframe: METRICS_TIMEFRAME,
        language: trendsLanguage(language),
      },
    });
    const points = response?.data?.series?.[term] || [];
    const series = points
      .map((point) => ({ date: point.date, value: Number(point.value) }))
      .filter((point) => Number.isFinite(point.value));
    if (series.length > 0) {
      const avg = series.reduce((sum, point) => sum + point.value, 0) / series.length;
      return {
        ok: true,
        status: 200,
        interest: { avg: Math.round(avg * 10) / 10, series },
        source: response.provider || "trends_service",
      };
    }
  } catch {
    // Fall through to the free provider; its own errors stay honest.
  }
  return fetchInterestOverTime({ term, country, language });
}
