import { prisma } from "./db";
import { normalizeTerm } from "./keywords";
import { isKnownMarket } from "./markets";
import { isKnownLanguage } from "./languages";
import { METRICS_TTL_MS, metricIsFresh, summarizeTermMetrics } from "./metrics";
import { estimateSearchVolume } from "./estimate";
import { normalizePagination } from "./pagination";
import { summarizeSeoDifficulty } from "./intelligence/difficulty";

export const DATABASE_NOTICE =
  "Every metric keeps its source and capturedAt timestamp. Freshness is computed locally from the same TTLs used to avoid repeated provider requests; nothing is refreshed silently.";

const KIND_TTL_SOURCE = {
  search_volume: ["google_ads", "verified"],
  competition: ["google_ads", "verified"],
  competition_index: ["google_ads", "verified"],
  bid_low: ["google_ads", "verified"],
  bid_high: ["google_ads", "verified"],
  interest_index: ["google_trends", "third_party"],
  gsc_impressions: ["gsc", "verified"],
  gsc_clicks: ["gsc", "verified"],
  gsc_position: ["gsc", "verified"],
};

// Freshness per metric kind: fresh (within provider TTL), stale (present but
// older), or missing (no data). Never invents data.
export function computeFreshness(rows, now = Date.now()) {
  const states = {};
  for (const [kind, [provider]] of Object.entries(KIND_TTL_SOURCE)) {
    const best = rows
      .filter((row) => row.metricKind === kind)
      .sort((a, b) => new Date(b.capturedAt) - new Date(a.capturedAt))[0];
    if (!best) {
      states[kind] = { state: "missing", capturedAt: null };
      continue;
    }
    const ttl = provider === "google_ads" ? METRICS_TTL_MS.google_ads : provider === "gsc" ? 7 * 24 * 60 * 60 * 1000 : METRICS_TTL_MS.google_trends;
    states[kind] = {
      state: metricIsFresh(best, now, ttl) ? "fresh" : "stale",
      capturedAt: best.capturedAt,
      source: best.source,
    };
  }
  return states;
}

function summaryForRows(rows) {
  const summary = summarizeTermMetrics(rows);
  const volumeHistory = rows
    .filter((row) => row.metricKind === "search_volume" && Array.isArray(row.raw?.monthlySearchVolumes))
    .sort((a, b) => new Date(b.capturedAt) - new Date(a.capturedAt))[0];
  const unwrap = (candidate) => (candidate ? candidate.value : null);
  return {
    searchVolume: summary.searchVolume ? summary.searchVolume.value : null,
    searchVolumeSource: summary.searchVolume?.source ?? null,
    competition: unwrap(summary.competition),
    competitionIndex: unwrap(summary.competitionIndex),
    interestIndex: unwrap(summary.interestIndex),
    keywordDifficulty: unwrap(summary.keywordDifficulty),
    bidLow: unwrap(summary.bidLow),
    bidHigh: unwrap(summary.bidHigh),
    monthlySearchVolumes: summary.monthlySearchVolumes,
    seoDifficulty: summarizeSeoDifficulty(rows),
    lastUpdated: rows.length > 0 ? rows.reduce((latest, row) => (new Date(row.capturedAt) > new Date(latest) ? row.capturedAt : latest), rows[0].capturedAt) : null,
  };
}

// Attached only when no verified volume exists; the estimate carries its own
// provenance (inputs, methodology, confidence) from lib/estimate.js.
function withVolumeEstimate(summary, rows) {
  if (summary.searchVolumeSource) return summary;
  return { ...summary, volumeEstimate: estimateSearchVolume(rows) };
}

export async function listKeywordDatabase({ query = "", country = "", language = "", limit = 50, offset = 0, userId } = {}) {
  const cleanQuery = String(query || "").trim();
  const where = userId ? { userId } : {};
  if (cleanQuery) {
    where.term = { contains: normalizeTerm(cleanQuery), mode: "insensitive" };
  }
  if (country) {
    if (!isKnownMarket(country)) throw new Error("Choose a supported market.");
    where.country = country;
  }
  if (language) {
    if (!isKnownLanguage(language)) throw new Error("Choose a supported language.");
    where.language = language;
  }
  const { limit: take, offset: skip } = normalizePagination({ limit, offset, defaultLimit: 50 });

  const [keywords, total] = await Promise.all([
    prisma.keyword.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      take,
      skip,
      include: {
        metrics: true,
        collections: { include: { collection: { select: { id: true, name: true } } } },
        projects: { include: { project: { select: { id: true, name: true } } } },
        _count: { select: { serp: true, trends: true } },
      },
    }),
    prisma.keyword.count({ where }),
  ]);

  return {
    total,
    limit: take,
    offset: skip,
    keywords: keywords.map((keyword) => {
      const summary = summaryForRows(keyword.metrics);
      return {
        id: keyword.id,
        term: keyword.term,
        country: keyword.country,
        language: keyword.language,
        ...withVolumeEstimate(summary, keyword.metrics),
        freshness: computeFreshness(keyword.metrics),
        collections: keyword.collections.map((entry) => entry.collection),
        projects: keyword.projects.map((entry) => entry.project),
        serpSnapshots: keyword._count.serp,
        trendPoints: keyword._count.trends,
        updatedAt: keyword.updatedAt,
      };
    }),
    notice: DATABASE_NOTICE,
  };
}

export async function keywordDetail({ term, country, language, userId }) {
  const clean = normalizeTerm(term);
  if (!clean) throw new Error("Provide a keyword.");
  const keyword = await prisma.keyword.findFirst({
    where: { term: clean, language, country, ...(userId ? { userId } : {}) },
    include: {
      metrics: { orderBy: { capturedAt: "desc" } },
      trends: { orderBy: { period: "asc" } },
      collections: { include: { collection: { select: { id: true, name: true } } } },
      projects: { include: { project: { select: { id: true, name: true } } } },
    },
  });
  if (!keyword) {
    throw new Error("Keyword not found in the database.");
  }
  const jobs = await prisma.keywordResearchJob.findMany({
    where: { query: clean, market: country, ...(userId ? { userId } : {}) },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
  const serpCount = await prisma.serpResult.count({ where: { keywordId: keyword.id } });

  const trendsBySource = {};
  for (const point of keyword.trends) {
    if (!trendsBySource[point.source]) trendsBySource[point.source] = [];
    trendsBySource[point.source].push({ period: point.period, value: point.value });
  }

  return {
    id: keyword.id,
    term: keyword.term,
    country: keyword.country,
    language: keyword.language,
    createdAt: keyword.createdAt,
    updatedAt: keyword.updatedAt,
    summary: withVolumeEstimate(summaryForRows(keyword.metrics), keyword.metrics),
    freshness: computeFreshness(keyword.metrics),
    metricsHistory: keyword.metrics.map((row) => ({
      metricKind: row.metricKind,
      source: row.source,
      value: row.value,
      textValue: row.textValue,
      capturedAt: row.capturedAt,
    })),
    trends: trendsBySource,
    serpSnapshots: serpCount,
    collections: keyword.collections.map((entry) => entry.collection),
    // Project membership carries per-project research metadata.
    projects: keyword.projects.map((entry) => ({
      ...entry.project,
      notes: entry.notes ?? null,
      tags: entry.tags ?? [],
    })),
    searchHistory: jobs.map((job) => ({
      status: job.status,
      provider: job.provider,
      market: job.market,
      createdAt: job.createdAt,
      error: job.error,
    })),
    notice: DATABASE_NOTICE,
  };
}

// Country-based comparison for the same normalized term across markets.
export async function compareCountries({ term, userId }) {
  const clean = normalizeTerm(term);
  if (!clean) throw new Error("Provide a keyword.");
  const keywords = await prisma.keyword.findMany({
    where: { term: clean, ...(userId ? { userId } : {}) },
    include: { metrics: true, _count: { select: { serp: true, trends: true } } },
  });
  return {
    term: clean,
    markets: keywords
      .map((keyword) => ({
        country: keyword.country,
        language: keyword.language,
        ...withVolumeEstimate(summaryForRows(keyword.metrics), keyword.metrics),
        freshness: computeFreshness(keyword.metrics),
        serpSnapshots: keyword._count.serp,
        trendPoints: keyword._count.trends,
      }))
      .sort((a, b) => a.country.localeCompare(b.country)),
    notice: "The same term is compared across stored markets using each market's own metrics. Trends interest is a relative index, never search volume.",
  };
}

export async function listCollections({ userId } = {}) {
  const collections = await prisma.keywordCollection.findMany({
    where: userId ? { userId } : {},
    orderBy: { updatedAt: "desc" },
    include: { _count: { select: { keywords: true } } },
  });
  return {
    collections: collections.map((collection) => ({
      id: collection.id,
      name: collection.name,
      description: collection.description,
      keywordCount: collection._count.keywords,
      createdAt: collection.createdAt,
      updatedAt: collection.updatedAt,
    })),
  };
}

export async function createCollection({ name, description = "", keywordIds = [], userId }) {
  const cleanName = String(name || "").trim();
  if (cleanName.length < 2 || cleanName.length > 60) {
    throw new Error("Collection names must be 2–60 characters.");
  }
  const collection = await prisma.keywordCollection.create({
    data: { name: cleanName, description: String(description || "").trim() || null, userId: userId || null },
  });
  if (Array.isArray(keywordIds) && keywordIds.length > 0) {
    await addKeywordsToCollection(collection.id, keywordIds, { userId });
  }
  return collection;
}

export async function addKeywordsToCollection(collectionId, keywordIds, { userId } = {}) {
  const ids = [...new Set(Array.isArray(keywordIds) ? keywordIds.filter(Boolean) : [])];
  if (ids.length === 0) throw new Error("Select at least one keyword.");
  const valid = await prisma.keyword.findMany({ where: { id: { in: ids }, ...(userId ? { userId } : {}) }, select: { id: true } });
  if (valid.length === 0) throw new Error("No matching stored keywords.");
  await prisma.collectionKeyword.createMany({
    data: valid.map((keyword) => ({ collectionId, keywordId: keyword.id })),
    skipDuplicates: true,
  });
  return valid.length;
}

export async function removeKeywordsFromCollection(collectionId, keywordIds) {
  const ids = [...new Set(Array.isArray(keywordIds) ? keywordIds.filter(Boolean) : [])];
  if (ids.length === 0) throw new Error("Select at least one keyword.");
  const result = await prisma.collectionKeyword.deleteMany({ where: { collectionId, keywordId: { in: ids } } });
  if (result.count === 0) throw new Error("None of the selected keywords are in this collection.");
  return result.count;
}

export async function deleteCollection(collectionId, { userId } = {}) {
  const collection = await prisma.keywordCollection.findFirst({ where: { id: collectionId, ...(userId ? { userId } : {}) } });
  if (!collection) throw new Error("Collection not found.");
  await prisma.keywordCollection.delete({ where: { id: collectionId } });
  return collection.name;
}

export async function collectionKeywords(collectionId, { userId } = {}) {
  const collection = await prisma.keywordCollection.findFirst({
    where: { id: collectionId, ...(userId ? { userId } : {}) },
    include: {
      keywords: {
        include: { keyword: { include: { metrics: true } } },
        orderBy: { createdAt: "desc" },
      },
    },
  });
  if (!collection) throw new Error("Collection not found.");
  return {
    collection: { id: collection.id, name: collection.name, description: collection.description },
    keywords: collection.keywords.map((entry) => {
      const summary = withVolumeEstimate(summaryForRows(entry.keyword.metrics), entry.keyword.metrics);
      return {
        id: entry.keyword.id,
        term: entry.keyword.term,
        country: entry.keyword.country,
        language: entry.keyword.language,
        ...summary,
        freshness: computeFreshness(entry.keyword.metrics),
        addedAt: entry.createdAt,
      };
    }),
  };
}

export async function searchHistory({ limit = 50, userId } = {}) {
  const jobs = await prisma.keywordResearchJob.findMany({
    where: userId ? { userId } : {},
    orderBy: { createdAt: "desc" },
    take: Math.min(Number(limit) || 50, 200),
  });
  return {
    jobs: jobs.map((job) => ({
      id: job.id,
      query: job.query,
      market: job.market,
      status: job.status,
      provider: job.provider,
      error: job.error,
      createdAt: job.createdAt,
    })),
    notice: "Search history comes from stored research jobs. Failed jobs keep their error message; nothing is retried silently.",
  };
}
