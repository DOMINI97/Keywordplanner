import { prisma } from "./db";
import { normalizeTerm, upsertKeywordRecord, findKeywordRecord } from "./keywords";
import { isKnownMarket } from "./markets";
import { isKnownLanguage } from "./languages";
import {
  fetchHistoricalMetrics,
  isAdsConfigured,
  adsCredentials,
  GOOGLE_ADS_ENV_VARS,
  OPTIONAL_ENV_VARS,
} from "./providers/googleAds";
import { fetchInterestForMetrics } from "./providers/trendsInterestForMetrics";
import {
  fetchDataForSeoKeywordData,
  fetchDataForSeoKeywordDifficulty,
  dataForSeoCredentials,
  describeDataForSeoError,
  isDataForSeoConfigured,
} from "./providers/dataForSeo";

export const METRICS_TTL_MS = {
  google_ads: 7 * 24 * 60 * 60 * 1000,
  google_trends: 24 * 60 * 60 * 1000,
  dataforseo: 7 * 24 * 60 * 60 * 1000,
  dataforseo_labs: 7 * 24 * 60 * 60 * 1000,
};

export const MAX_METRICS_TERMS = 50;
const REQUEST_SPACING_MS = 300;

export const METRICS_NOTICE =
  "Metrics come only from configured providers and are labelled with their source. DataForSEO values are third-party estimates; Google Ads values are verified. Missing data is shown as unavailable. When verified volume is absent, KeywordLab may show a documented, very-low-confidence estimate derived from stored Google Trends interest — always labelled as an estimate and never presented as verified search volume.";

export function validateMetricsRequest({ terms, country, language }) {
  if (!Array.isArray(terms) || terms.length === 0) {
    return { error: "Provide at least one keyword." };
  }
  if (terms.length > MAX_METRICS_TERMS) {
    return { error: `Fetch metrics for at most ${MAX_METRICS_TERMS} keywords at a time.` };
  }
  if (!isKnownMarket(country)) {
    return { error: "Choose a supported market." };
  }
  if (!isKnownLanguage(language)) {
    return { error: "Choose a supported language." };
  }
  return { terms: terms.map((term) => normalizeTerm(term)).filter((term) => term.length >= 2 && term.length <= 120) };
}

export function metricIsFresh(metric, now = Date.now(), ttlMs = METRICS_TTL_MS.google_ads) {
  if (!metric) return false;
  const capturedAt = new Date(metric.capturedAt).getTime();
  return Number.isFinite(capturedAt) && now - capturedAt < ttlMs;
}

const KIND_TO_FIELD = {
  search_volume: "searchVolume",
  competition: "competition",
  competition_index: "competitionIndex",
  bid_low: "bidLow",
  bid_high: "bidHigh",
  interest_index: "interestIndex",
  keyword_difficulty: "keywordDifficulty",
};

const SOURCE_PRIORITY = { verified: 0, third_party: 1, internal: 2, sample: 3 };

export function summarizeTermMetrics(metricRows) {
  const summary = {
    searchVolume: null,
    competition: null,
    competitionIndex: null,
    bidLow: null,
    bidHigh: null,
    monthlySearchVolumes: null,
    interestIndex: null,
    keywordDifficulty: null,
  };
  for (const row of metricRows) {
    const field = KIND_TO_FIELD[row.metricKind];
    if (!field) continue;
    const candidate = {
      value: row.value ?? row.textValue,
      source: row.source,
      updatedAt: row.capturedAt,
      raw: row.raw ?? null,
    };
    const existing = summary[field];
    const better =
      !existing ||
      SOURCE_PRIORITY[row.source] < SOURCE_PRIORITY[existing.source] ||
      (SOURCE_PRIORITY[row.source] === SOURCE_PRIORITY[existing.source] &&
        new Date(row.capturedAt) > new Date(existing.updatedAt));
    if (better) summary[field] = candidate;
  }
  const volumeRow = metricRows.find((row) => row.metricKind === "search_volume" && summary.searchVolume && row.capturedAt === summary.searchVolume.updatedAt && row.source === summary.searchVolume.source);
  if (volumeRow && Array.isArray(volumeRow.raw?.monthlySearchVolumes)) {
    summary.monthlySearchVolumes = volumeRow.raw.monthlySearchVolumes;
  }
  return summary;
}

function spacingDelay(lastNetworkCallAt, spacingMs, now = Date.now()) {
  if (lastNetworkCallAt === null) return 0;
  return Math.max(0, spacingMs - (now - lastNetworkCallAt));
}

async function logUsage(provider, endpoint, status, cached) {
  await prisma.apiUsage.create({ data: { provider, endpoint, status, cached } });
}

const MONTH_INDEX = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

// Maps Ads month labels ("JAN".."DEC") to a 0-based month index.
export function monthLabelToIndex(label) {
  return MONTH_INDEX[String(label || "").trim().toLowerCase()] ?? null;
}

// Persists a time series into KeywordTrend (unique per keyword/period/source).
export async function storeTrendSeries(keywordId, source, points) {
  const rows = [];
  for (const point of points) {
    const period = point.period instanceof Date ? point.period : new Date(point.period);
    if (!Number.isFinite(period.getTime()) || !Number.isFinite(Number(point.value))) continue;
    rows.push({ keywordId, source, period, value: Number(point.value) });
  }
  if (rows.length === 0) return 0;
  await prisma.keywordTrend.createMany({ data: rows, skipDuplicates: true });
  return rows.length;
}

function monthlyVolumesToTrendPoints(monthlySearchVolumes) {
  if (!Array.isArray(monthlySearchVolumes)) return [];
  return monthlySearchVolumes
    .map((entry) => {
      const monthIndex = monthLabelToIndex(entry.month);
      const year = Number(entry.year);
      if (monthIndex === null || !Number.isFinite(year) || !Number.isFinite(Number(entry.searches))) return null;
      return { period: new Date(Date.UTC(year, monthIndex, 1)), value: Number(entry.searches) };
    })
    .filter(Boolean);
}

async function storeMetrics(keywordId, provider, source, records) {
  const data = [];
  for (const record of records) {
    if (record.avgMonthlySearches !== undefined) {
      data.push({
        keywordId,
        source,
        metricKind: "search_volume",
        value: record.avgMonthlySearches,
        raw: { monthlySearchVolumes: record.monthlySearchVolumes },
        capturedAt: new Date(),
      });
    }
    if (record.competition !== undefined) {
      data.push({ keywordId, source, metricKind: "competition", textValue: record.competition, capturedAt: new Date() });
    }
    if (record.competitionIndex !== undefined) {
      data.push({ keywordId, source, metricKind: "competition_index", value: record.competitionIndex, capturedAt: new Date() });
    }
    if (record.bidLow !== undefined) {
      data.push({
        keywordId,
        source,
        metricKind: "bid_low",
        value: record.bidLow,
        raw: { unit: record.bidCurrency || "account currency per click" },
        capturedAt: new Date(),
      });
    }
    if (record.bidHigh !== undefined) {
      data.push({
        keywordId,
        source,
        metricKind: "bid_high",
        value: record.bidHigh,
        raw: { unit: record.bidCurrency || "account currency per click" },
        capturedAt: new Date(),
      });
    }
    if (record.interest !== undefined) {
      data.push({
        keywordId,
        source,
        metricKind: "interest_index",
        value: record.interest.avg,
        raw: { series: record.interest.series, note: "relative interest 0-100, not search volume" },
        capturedAt: new Date(),
      });
    }
    if (record.keywordDifficulty !== undefined) {
      data.push({
        keywordId,
        source,
        metricKind: "keyword_difficulty",
        value: record.keywordDifficulty,
        raw: { note: "DataForSEO Labs keyword difficulty (0-100), third-party metric" },
        capturedAt: new Date(),
      });
    }
  }
  if (data.length > 0) {
    await prisma.keywordMetric.createMany({ data });
  }
  let trendRows = 0;
  for (const record of records) {
    if (Array.isArray(record.monthlySearchVolumes)) {
      trendRows += await storeTrendSeries(keywordId, record.trendSource || "google_ads", monthlyVolumesToTrendPoints(record.monthlySearchVolumes));
    }
    if (record.interest?.series) {
      trendRows += await storeTrendSeries(
        keywordId,
        "google_trends",
        record.interest.series.map((point) => ({ period: point.date, value: point.value })),
      );
    }
  }
  return data.length + trendRows;
}

async function ensureKeywords(terms, country, language, userId, guestIpHash, { createMissing = true } = {}) {
  const keywords = [];
  for (const term of terms) {
    if (!createMissing && guestIpHash && !userId) {
      const existing = await findKeywordRecord({ term, country, language, userId: null, guestIpHash });
      if (!existing) throw new Error("Save this keyword before fetching metrics.");
      keywords.push(existing);
    } else {
      keywords.push(await upsertKeywordRecord({ term, country, language, userId, guestIpHash }));
    }
  }
  return keywords;
}

export async function fetchTermMetrics({ terms, country, language, providers, now = Date.now(), userId, guestIpHash, createMissing = true }) {
  const validation = validateMetricsRequest({ terms, country, language });
  if (validation.error) throw new Error(validation.error);
  const cleanTerms = validation.terms.length > 0 ? [...new Set(validation.terms)] : [];
  if (cleanTerms.length === 0) {
    throw new Error("Provide valid keywords between 2 and 120 characters.");
  }

  const requestedProviders = Array.isArray(providers) && providers.length > 0
    ? providers
    : [
        "google_ads",
        "google_trends",
        ...(isDataForSeoConfigured() ? ["dataforseo", "dataforseo_labs"] : []),
      ];
  const keywords = await ensureKeywords(cleanTerms, country, language, userId, guestIpHash, { createMissing });
  const keywordIds = keywords.map((keyword) => keyword.id);

  const providerStatus = [];
  let lastNetworkCallAt = null;
  const missingTerms = async (providerId, kinds) => {
    const rows = await prisma.keywordMetric.findMany({
      where: { keywordId: { in: keywordIds }, source: providerId === "google_ads" ? "verified" : "third_party", metricKind: { in: kinds } },
    });
    const fresh = new Set();
    for (const row of rows) {
      if (metricIsFresh(row, now, METRICS_TTL_MS[providerId])) fresh.add(row.keywordId);
    }
    return keywords.filter((keyword) => !fresh.has(keyword.id)).map((keyword) => keyword.term);
  };

  for (const providerId of requestedProviders) {
    if (providerId === "google_ads") {
      const { missing: missingEnv } = adsCredentials();
      if (!isAdsConfigured()) {
        providerStatus.push({ id: providerId, status: "not_configured", missingEnv, note: "Add the Google Ads environment variables to enable verified metrics." });
        continue;
      }
      const needTerms = await missingTerms(providerId, ["search_volume", "competition"]);
      if (needTerms.length === 0) {
        providerStatus.push({ id: providerId, status: "cached", count: keywords.length });
        await logUsage(providerId, `metrics:${country}/${language}`, 200, true);
        continue;
      }
      await new Promise((resolve) => setTimeout(resolve, spacingDelay(lastNetworkCallAt, REQUEST_SPACING_MS)));
      const result = await fetchHistoricalMetrics({ terms: needTerms, country, language });
      lastNetworkCallAt = Date.now();
      if (result.ok) {
        const termToKeyword = new Map(keywords.map((keyword) => [keyword.term, keyword]));
        let stored = 0;
        for (const record of result.results) {
          const keyword = termToKeyword.get(normalizeTerm(record.term));
          if (keyword) stored += await storeMetrics(keyword.id, providerId, "verified", [record]);
        }
        providerStatus.push({ id: providerId, status: "ok", fetched: needTerms.length, stored });
        await logUsage(providerId, `metrics:${country}/${language}`, result.status, false);
      } else {
        providerStatus.push({ id: providerId, status: "failed", error: result.error, missingEnv: result.missing });
        await logUsage(providerId, `metrics:${country}/${language}`, result.status, false);
      }
      continue;
    }

    if (providerId === "dataforseo") {
      const credentials = dataForSeoCredentials();
      if (!credentials.configured) {
        providerStatus.push({
          id: providerId,
          status: "not_configured",
          missingEnv: credentials.missing,
          note: "Set DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD (or DATAFORSEO_API_KEY) to enable DataForSEO keyword data.",
        });
        continue;
      }
      const needTerms = await missingTerms(providerId, ["search_volume", "competition"]);
      if (needTerms.length === 0) {
        providerStatus.push({ id: providerId, status: "cached", count: keywords.length });
        await logUsage(providerId, `metrics:${country}/${language}`, 200, true);
        continue;
      }
      await new Promise((resolve) => setTimeout(resolve, spacingDelay(lastNetworkCallAt, REQUEST_SPACING_MS)));
      const result = await fetchDataForSeoKeywordData({ terms: needTerms, country, language });
      lastNetworkCallAt = Date.now();
      if (result.ok) {
        const termToKeyword = new Map(keywords.map((keyword) => [keyword.term, keyword]));
        let stored = 0;
        for (const record of result.results) {
          const keyword = termToKeyword.get(normalizeTerm(record.term));
          if (keyword) stored += await storeMetrics(keyword.id, providerId, "third_party", [record]);
        }
        providerStatus.push({ id: providerId, status: "ok", fetched: needTerms.length, stored });
        await logUsage(providerId, `metrics:${country}/${language}`, result.status, false);
      } else {
        providerStatus.push({ id: providerId, status: "failed", error: describeDataForSeoError(result.error), missingEnv: result.missing });
        await logUsage(providerId, `metrics:${country}/${language}`, result.status, false);
      }
      continue;
    }

    if (providerId === "dataforseo_labs") {
      const credentials = dataForSeoCredentials();
      if (!credentials.configured) {
        providerStatus.push({
          id: providerId,
          status: "not_configured",
          missingEnv: credentials.missing,
          note: "Set DataForSEO credentials to add third-party keyword difficulty.",
        });
        continue;
      }
      const needTerms = await missingTerms(providerId, ["keyword_difficulty"]);
      if (needTerms.length === 0) {
        providerStatus.push({ id: providerId, status: "cached", count: keywords.length });
        await logUsage(providerId, `difficulty:${country}/${language}`, 200, true);
        continue;
      }
      await new Promise((resolve) => setTimeout(resolve, spacingDelay(lastNetworkCallAt, REQUEST_SPACING_MS)));
      const result = await fetchDataForSeoKeywordDifficulty({ terms: needTerms, country, language });
      lastNetworkCallAt = Date.now();
      if (result.ok) {
        const termToKeyword = new Map(keywords.map((keyword) => [keyword.term, keyword]));
        let stored = 0;
        for (const row of result.results) {
          const keyword = termToKeyword.get(normalizeTerm(row.term));
          if (keyword) stored += await storeMetrics(keyword.id, providerId, "third_party", [{ keywordDifficulty: row.difficulty }]);
        }
        providerStatus.push({ id: providerId, status: "ok", fetched: needTerms.length, stored });
        await logUsage(providerId, `difficulty:${country}/${language}`, result.status, false);
      } else {
        providerStatus.push({ id: providerId, status: "failed", error: describeDataForSeoError(result.error), missingEnv: result.missing });
        await logUsage(providerId, `difficulty:${country}/${language}`, result.status, false);
      }
      continue;
    }

    if (providerId === "google_trends") {
      const needTerms = await missingTerms(providerId, ["interest_index"]);
      if (needTerms.length === 0) {
        providerStatus.push({ id: providerId, status: "cached", count: keywords.length });
        await logUsage(providerId, `metrics:${country}/${language}`, 200, true);
        continue;
      }
      let stored = 0;
      let rateLimited = false;
      let lastError = null;
      for (const [index, term] of needTerms.entries()) {
        if (rateLimited) break;
        await new Promise((resolve) => setTimeout(resolve, spacingDelay(lastNetworkCallAt, REQUEST_SPACING_MS)));
        const result = await fetchInterestForMetrics({ term, country, language });
        lastNetworkCallAt = Date.now();
        await logUsage(providerId, `interest:${country}/${language}`, result.status, false);
        if (result.ok) {
          const keyword = keywords.find((item) => item.term === term);
          stored += await storeMetrics(keyword.id, providerId, "third_party", [{ interest: result.interest }]);
        } else {
          lastError = result.error;
          if (result.status === 429) rateLimited = true;
        }
      }
      providerStatus.push(
        rateLimited || lastError
          ? { id: providerId, status: "failed", error: lastError, stored, note: rateLimited ? "Stopped after rate limiting to respect provider limits." : undefined }
          : { id: providerId, status: "ok", fetched: needTerms.length, stored },
      );
      continue;
    }

    providerStatus.push({ id: providerId, status: "skipped", error: "unknown provider" });
  }

  const metricRows = await prisma.keywordMetric.findMany({
    where: { keywordId: { in: keywordIds } },
    orderBy: { capturedAt: "desc" },
  });

  const results = keywords.map((keyword) => {
    const summary = summarizeTermMetrics(metricRows.filter((row) => row.keywordId === keyword.id));
    return {
      term: keyword.term,
      country,
      language,
      ...summary,
      unavailable: Object.entries(summary)
        .filter(([field, value]) => field !== "monthlySearchVolumes" && !value)
        .map(([field]) => field),
      lastUpdated: metricRows.find((row) => row.keywordId === keyword.id)?.capturedAt ?? null,
    };
  });

  return { country, language, terms: results, providers: providerStatus, notice: METRICS_NOTICE };
}
