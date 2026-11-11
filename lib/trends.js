import { prisma } from "./db";
import { normalizeTerm } from "./keywords";
import { isKnownMarket } from "./markets";
import { isKnownLanguage } from "./languages";
import { fetchInterestOverTime } from "./providers/trendsInterest";
import { getOrFetchCache, buildCacheKey } from "./cache";

export const TRENDS_TTL_MS = 12 * 60 * 60 * 1000;
export const TRENDS_NOTICE =
  "Google Trends interest is a relative popularity index (0–100), not monthly search volume. Trends values are always labelled third_party and are never presented as absolute volumes.";

export function groupTrendSeries(rows) {
  const bySource = new Map();
  for (const row of rows) {
    if (!bySource.has(row.source)) bySource.set(row.source, []);
    bySource.get(row.source).push({ period: row.period.toISOString(), value: row.value });
  }
  return Object.fromEntries(bySource);
}

export async function trendsForKeyword({ term, country, language = "en" }) {
  const clean = normalizeTerm(term);
  if (!clean) throw new Error("Provide a keyword.");
  if (!isKnownMarket(country)) throw new Error("Choose a supported market.");
  if (!isKnownLanguage(language)) throw new Error("Choose a supported language.");
  const keyword = await prisma.keyword.findUnique({
    where: { term_language_country: { term: clean, language, country } },
  });
  if (!keyword) {
    return {
      found: false,
      series: {},
      notice: "Keyword is not stored yet. Save it via discovery or the explorer, then refresh trends.",
    };
  }
  const rows = await prisma.keywordTrend.findMany({
    where: { keywordId: keyword.id },
    orderBy: { period: "asc" },
    take: 500,
  });
  return {
    found: true,
    term: keyword.term,
    country: keyword.country,
    language: keyword.language,
    series: groupTrendSeries(rows),
    interestIndex: null,
    notice: TRENDS_NOTICE,
  };
}

// Refreshes the interest timeline for one keyword. Uses the ProviderCache so
// repeated refreshes within the TTL never hit Google Trends again.
export async function refreshTrends({ term, country, language = "en" }) {
  const clean = normalizeTerm(term);
  if (!clean) throw new Error("Provide a keyword.");
  if (!isKnownMarket(country)) throw new Error("Choose a supported market.");
  if (!isKnownLanguage(language)) throw new Error("Choose a supported language.");

  const keyword = await prisma.keyword.upsert({
    where: { term_language_country: { term: clean, language, country } },
    update: {},
    create: { term: clean, language, country },
  });

  const key = buildCacheKey("trends", [clean, language, country]);
  const result = await getOrFetchCache({
    key,
    provider: "google_trends",
    ttlMs: TRENDS_TTL_MS,
    fetcher: async () => {
      const response = await fetchInterestOverTime({ term: clean, country, language });
      if (!response.ok) return { ok: false, error: response.error };
      return { ok: true, payload: { interest: response.interest } };
    },
  });

  if (result.error) {
    return { ok: false, error: result.error, notice: "Trends refresh failed. Cached series (if any) are still shown." };
  }
  if (!result.payload?.interest) {
    return { ok: false, error: "no interest data", notice: "Provider returned no interest data. Cached series (if any) are still shown." };
  }

  const points = result.payload.interest.series.map((point) => ({ period: point.date, value: point.value }));
  await prisma.keywordTrend.createMany({
    data: points
      .map((point) => {
        const period = new Date(point.period);
        return Number.isFinite(period.getTime()) && Number.isFinite(point.value)
          ? { keywordId: keyword.id, source: "google_trends", period, value: point.value }
          : null;
      })
      .filter(Boolean),
    skipDuplicates: true,
  });

  await prisma.keywordMetric.createMany({
    data: [
      {
        keywordId: keyword.id,
        source: "third_party",
        metricKind: "interest_index",
        value: result.payload.interest.avg,
        raw: { note: "relative interest 0-100, not search volume", cached: result.cached },
        capturedAt: new Date(),
      },
    ],
  });

  const rows = await prisma.keywordTrend.findMany({
    where: { keywordId: keyword.id, source: "google_trends" },
    orderBy: { period: "asc" },
    take: 500,
  });

  return {
    ok: true,
    cached: result.cached,
    term: keyword.term,
    points: rows.length,
    notice: result.cached
      ? "Served from cache — no new request was made to Google Trends."
      : TRENDS_NOTICE,
  };
}
