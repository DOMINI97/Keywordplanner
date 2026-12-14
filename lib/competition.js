import { prisma } from "./db";
import { findKeywordRecord, normalizeTerm } from "./keywords";
import { isKnownMarket } from "./markets";
import { isKnownLanguage } from "./languages";
import { fetchTermMetrics, summarizeTermMetrics, validateMetricsRequest } from "./metrics";
import {
  calculateDifficulty,
  classifySeoDifficulty,
  summarizeSeoDifficulty,
} from "./intelligence/difficulty";
import {
  describeSerpExternalError,
  fetchExternalSerp,
  serpExternalCredentials,
} from "./providers/serpExternal";
import { LOOKUP_MIN_INTERVAL_HOURS, storeSerpSnapshot } from "./serp";
import { labelSerpSource } from "./sources";

export const MAX_COMPETITION_TERMS = 25;
export const SEO_DIFFICULTY_METRIC_KIND = "difficulty_score";
export const SEO_DIFFICULTY_SOURCE = "internal";

export const COMPETITION_NOTICE =
  "SEO difficulty is an estimated organic competition score (0-100), not a Google metric. It uses the top 10 stored organic results, reuses SERP snapshots for 6 hours, and only includes backlink/authority factors when a real provider supplies them. Paid-search competition is separate: Google Ads when verified, or DataForSEO as a clearly-labelled third-party estimate.";

export function isSerpSnapshotFresh(capturedAt, now = Date.now()) {
  if (!capturedAt) return false;
  const timestamp = new Date(capturedAt).getTime();
  return Number.isFinite(timestamp) && now - timestamp < LOOKUP_MIN_INTERVAL_HOURS * 3_600_000;
}

export function shouldRefreshSerp({ latest, force = false, now = Date.now() } = {}) {
  if (force) return true;
  if (!latest) return true;
  return !isSerpSnapshotFresh(latest.capturedAt, now);
}

// Reads the newest stored snapshot (top 10) for one keyword. Snapshot rows are
// written with a shared capturedAt, so the newest timestamp identifies a set.
export async function loadStoredSerp(keywordId) {
  const latest = await prisma.serpResult.findFirst({
    where: { keywordId },
    orderBy: { capturedAt: "desc" },
    select: { capturedAt: true, source: true },
  });
  if (!latest) return null;
  const rows = await prisma.serpResult.findMany({
    where: { keywordId, capturedAt: latest.capturedAt },
    orderBy: { rank: "asc" },
    take: 10,
  });
  if (rows.length === 0) return null;
  return { rows, capturedAt: latest.capturedAt, source: latest.source };
}

async function logSerpUsage(status, cached) {
  try {
    await prisma.apiUsage.create({
      data: { provider: "external_serp", endpoint: "competition", status, cached },
    });
  } catch {
    // Usage logging is best-effort and never blocks analysis.
  }
}

// Fetches a fresh top-10 organic snapshot only when the cached snapshot is
// missing or older than LOOKUP_MIN_INTERVAL_HOURS. Provider failures fall back
// to the last stored snapshot instead of losing previous research.
export async function getSerpForCompetition({ keyword, force = false, now = Date.now() } = {}) {
  const external = serpExternalCredentials();
  const stored = await loadStoredSerp(keyword.id);

  if (!shouldRefreshSerp({ latest: stored, force, now })) {
    await logSerpUsage(200, true);
    return {
      configured: external.configured,
      cached: true,
      stale: false,
      source: stored.source,
      sourceLabel: labelSerpSource(stored.source),
      capturedAt: stored.capturedAt,
      rows: stored.rows,
      rowsForScoring: stored.rows,
    };
  }

  if (!external.configured) {
    await logSerpUsage(0, Boolean(stored));
    return {
      configured: false,
      cached: Boolean(stored),
      stale: Boolean(stored),
      source: stored?.source || null,
      sourceLabel: stored ? labelSerpSource(stored.source) : null,
      capturedAt: stored?.capturedAt || null,
      rows: stored?.rows || [],
      rowsForScoring: stored?.rows || [],
      error: "credentials_not_configured",
      reason: "No external SERP provider is configured. Set DATAFORSEO_LOGIN/DATAFORSEO_PASSWORD (or DATAFORSEO_API_KEY), or SERP_EXTERNAL_ENDPOINT and SERP_EXTERNAL_API_KEY, to enable live competition analysis.",
    };
  }

  const response = await fetchExternalSerp({
    term: keyword.term,
    country: keyword.country,
    language: keyword.language,
  });
  await logSerpUsage(response.ok ? response.status : 0, false);
  const source = response.provider === "dataforseo" ? "dataforseo" : "external_provider";

  if (!response.ok) {
    const reason = describeSerpExternalError(response.error);
    return {
      configured: true,
      cached: Boolean(stored),
      stale: Boolean(stored),
      source: stored?.source || null,
      sourceLabel: stored ? labelSerpSource(stored.source) : null,
      capturedAt: stored?.capturedAt || null,
      rows: stored?.rows || [],
      rowsForScoring: stored?.rows || [],
      error: response.error,
      reason: `Live SERP lookup failed: ${reason}. ${stored ? "Using the last stored snapshot." : "No stored snapshot is available yet."}`,
    };
  }

  const capturedAt = new Date(now);
  const rows = response.results.map((row, index) => ({
    position: row.position ?? index + 1,
    url: row.url,
    title: row.title,
    snippet: row.snippet,
  }));
  await storeSerpSnapshot({ keywordId: keyword.id, rows, source, capturedAt });
  const storedRows = rows.map((row) => ({
    rank: row.position,
    url: row.url,
    title: row.title,
    snippet: row.snippet,
  }));
  return {
    configured: true,
    cached: false,
    stale: false,
    source,
    sourceLabel: labelSerpSource(source),
    capturedAt,
    rows: storedRows,
    rowsForScoring: storedRows,
  };
}

// Extracts the separate paid-search competition fields from the same stored
// metrics the rest of the app uses (Google Ads verified, or DataForSEO as a
// clearly-labelled third-party estimate).
export function competitionFromMetrics(metricRows) {
  const summary = summarizeTermMetrics(metricRows);
  const competition = summary.competition?.value ?? null;
  const competitionIndex = summary.competitionIndex?.value ?? null;
  const bidLow = summary.bidLow?.value ?? null;
  const bidHigh = summary.bidHigh?.value ?? null;
  const searchVolume = summary.searchVolume?.value ?? null;
  const updatedAt = [summary.competition, summary.competitionIndex, summary.bidLow, summary.bidHigh, summary.searchVolume]
    .map((entry) => entry?.updatedAt)
    .filter(Boolean)
    .sort((a, b) => new Date(b) - new Date(a))[0] || null;
  return {
    competition: typeof competition === "string" ? competition.toUpperCase() : null,
    competitionIndex: competitionIndex === null ? null : Number(competitionIndex),
    bidLow: bidLow === null ? null : Number(bidLow),
    bidHigh: bidHigh === null ? null : Number(bidHigh),
    searchVolume: searchVolume === null ? null : Number(searchVolume),
    source: summary.competition?.source || summary.competitionIndex?.source || null,
    updatedAt,
    available: Boolean(competition || competitionIndex !== null || bidLow !== null || bidHigh !== null),
  };
}

export function seoDifficultyFromMetrics(metricRows) {
  return summarizeSeoDifficulty(metricRows);
}

async function persistDifficultyMetric(keywordId, difficulty, serpData) {
  if (difficulty.score === null || difficulty.score === undefined) return null;
  const capturedAt = new Date();
  const raw = {
    state: difficulty.state,
    score: difficulty.score,
    label: difficulty.label,
    labelKey: difficulty.labelKey,
    confidence: difficulty.confidence,
    missing: difficulty.missing,
    availableSignals: difficulty.availableSignals,
    factors: difficulty.factors,
    factorDetails: difficulty.factorDetails,
    weightsUsed: difficulty.weightsUsed,
    signals: difficulty.signals,
    note: difficulty.note,
    methodology: difficulty.methodology,
    serp: {
      source: serpData.source,
      capturedAt: serpData.capturedAt,
      cached: serpData.cached,
      stale: serpData.stale,
      resultCount: serpData.rowsForScoring.length,
      error: serpData.error || null,
    },
  };
  const row = await prisma.keywordMetric.create({
    data: {
      keywordId,
      source: SEO_DIFFICULTY_SOURCE,
      metricKind: SEO_DIFFICULTY_METRIC_KIND,
      value: difficulty.score,
      confidence: difficulty.confidence,
      raw,
      capturedAt,
    },
  });
  return row;
}

export async function analyzeCompetitionForKeyword({ keyword, forceSerp = false, metricRows = null }) {
  const rows = metricRows || await prisma.keywordMetric.findMany({
    where: { keywordId: keyword.id },
    orderBy: { capturedAt: "desc" },
  });
  const serpData = await getSerpForCompetition({ keyword, force: forceSerp });
  const difficulty = calculateDifficulty(keyword.term, {
    serpResults: serpData.rowsForScoring,
  });
  if (difficulty.score !== null && difficulty.score !== undefined) {
    await persistDifficultyMetric(keyword.id, difficulty, serpData);
  }
  return {
    term: keyword.term,
    country: keyword.country,
    language: keyword.language,
    seo: {
      ...difficulty,
      capturedAt: new Date().toISOString(),
      serp: {
        source: serpData.source,
        sourceLabel: serpData.sourceLabel,
        capturedAt: serpData.capturedAt ? new Date(serpData.capturedAt).toISOString() : null,
        cached: Boolean(serpData.cached),
        stale: Boolean(serpData.stale),
        resultCount: serpData.rowsForScoring.length,
        error: serpData.error || null,
        reason: serpData.reason || null,
      },
    },
    ads: competitionFromMetrics(rows),
  };
}

export function validateCompetitionRequest({ terms, country, language }) {
  const validation = validateMetricsRequest({ terms, country, language });
  if (validation.error) return validation;
  if (validation.terms.length > MAX_COMPETITION_TERMS) {
    return { error: `Analyze at most ${MAX_COMPETITION_TERMS} keywords at a time.` };
  }
  if (!isKnownMarket(country)) return { error: "Choose a supported market." };
  if (!isKnownLanguage(language)) return { error: "Choose a supported language." };
  return { terms: [...new Set(validation.terms)] };
}

export async function analyzeCompetitionKeywords({
  terms,
  country,
  language,
  userId,
  guestIpHash,
  forceSerp = false,
  refreshAds = false,
  now = Date.now(),
}) {
  const validation = validateCompetitionRequest({ terms, country, language });
  if (validation.error) throw new Error(validation.error);
  const cleanTerms = validation.terms;
  if (cleanTerms.length === 0) throw new Error("Provide at least one keyword.");

  const keywords = [];
  const missing = [];
  for (const term of cleanTerms) {
    const keyword = await findKeywordRecord({
      term: normalizeTerm(term),
      country,
      language,
      userId,
      guestIpHash,
    });
    if (keyword) keywords.push(keyword);
    else missing.push(term);
  }
  if (keywords.length === 0) throw new Error("Save these keywords before analysing competition.");

  let adsProviders = [];
  if (refreshAds) {
    try {
      const metricsResult = await fetchTermMetrics({
        terms: keywords.map((keyword) => keyword.term),
        country,
        language,
        providers: ["google_ads"],
        userId,
        guestIpHash,
        createMissing: false,
        now,
      });
      adsProviders = metricsResult.providers || [];
    } catch (error) {
      adsProviders = [{ id: "google_ads", status: "failed", error: String(error?.message || error).slice(0, 300) }];
    }
  }

  const keywordIds = keywords.map((keyword) => keyword.id);
  const metricRows = keywordIds.length > 0
    ? await prisma.keywordMetric.findMany({
        where: { keywordId: { in: keywordIds } },
        orderBy: { capturedAt: "desc" },
      })
    : [];

  const results = [];
  for (const [index, keyword] of keywords.entries()) {
    if (index > 0) {
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
    try {
      const result = await analyzeCompetitionForKeyword({
        keyword,
        forceSerp,
        metricRows: metricRows.filter((row) => row.keywordId === keyword.id),
      });
      results.push(result);
    } catch (error) {
      results.push({
        term: keyword.term,
        country: keyword.country,
        language: keyword.language,
        seo: {
          ...calculateDifficulty(keyword.term, { serpResults: [] }),
          serp: { resultCount: 0, error: "analysis_failed", reason: String(error?.message || error).slice(0, 300) },
        },
        ads: competitionFromMetrics(metricRows.filter((row) => row.keywordId === keyword.id)),
        error: String(error?.message || error).slice(0, 300),
      });
    }
  }

  return {
    country,
    language,
    keywords: results,
    missingTerms: missing,
    providers: adsProviders,
    notice: COMPETITION_NOTICE,
  };
}

export { classifySeoDifficulty };
