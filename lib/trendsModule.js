import { prisma } from "./db";
import { normalizeTerm, findKeywordRecord, upsertKeywordRecord } from "./keywords";
import { isKnownLanguage } from "./languages";
import { isTrendsMarket, isTrendsTimeframe, trendsLanguage } from "./trendsMarkets";
import { callTrendsService } from "./trendsService";

export const TRENDS_PROVIDER_SOURCE = "google_trends";
const MAX_REGIONS = 100;
const MAX_RELATED = 50;

// Strong, shared validation for every Trends route. Messages start with
// "Provide"/"Choose"/"Enter" so lib/http.js treats them as user errors.
export function validateTrendsInput(body = {}, { minKeywords = 1, maxKeywords = 5 } = {}) {
  const rawKeywords = Array.isArray(body.keywords) ? body.keywords : [body.keyword].filter(Boolean);
  const keywords = [...new Set(rawKeywords.map((value) => normalizeTerm(value)).filter(Boolean))];
  if (keywords.length < minKeywords) {
    throw new Error(minKeywords > 1 ? `Provide at least ${minKeywords} distinct keywords to compare.` : "Provide a keyword.");
  }
  if (keywords.length > maxKeywords) throw new Error(`Provide at most ${maxKeywords} keywords.`);
  const country = String(body.country || "US").toUpperCase();
  if (!isTrendsMarket(country)) throw new Error("Choose a supported Trends market.");
  const language = String(body.language || "en").toLowerCase();
  if (!isKnownLanguage(language)) throw new Error("Choose a supported language.");
  const timeframe = String(body.timeframe || "today 12-m");
  if (!isTrendsTimeframe(timeframe)) throw new Error("Choose a supported date range.");
  return { keywords, country, language, timeframe };
}

function servicePayload({ keywords, country, language, timeframe }) {
  return {
    keywords,
    country,
    timeframe,
    language: trendsLanguage(language),
  };
}

export function normalizeTrendsError(error) {
  return error?.message || "Trends lookup failed.";
}

async function recordCollection({ userId, keyword, countryCode, status, source, errorMessage }) {
  try {
    await prisma.trendCollection.create({
      data: {
        userId: userId || null,
        keyword,
        countryCode,
        status,
        source: source || TRENDS_PROVIDER_SOURCE,
        errorMessage: errorMessage || null,
      },
    });
  } catch {
    // History is an audit trail, never a reason to fail a successful lookup.
  }
}

export async function saveInterestSeries({ userId, keywords, country, language, series }) {
  let stored = 0;
  for (const keywordTerm of keywords) {
    const points = series?.[keywordTerm] || [];
    if (!points.length) continue;
    const keyword = await upsertKeywordRecord({ term: keywordTerm, country, language, userId });
    const rows = points
      .map((point) => {
        const period = new Date(point.date);
        return Number.isFinite(period.getTime()) && Number.isFinite(Number(point.value))
          ? { keywordId: keyword.id, source: TRENDS_PROVIDER_SOURCE, period, value: Number(point.value) }
          : null;
      })
      .filter(Boolean);
    if (!rows.length) continue;
    const result = await prisma.keywordTrend.createMany({ data: rows, skipDuplicates: true });
    stored += result.count;
  }
  return stored;
}

export async function saveRegions({ userId, keywordTerm, country, language, regions, source }) {
  if (!regions?.length) return 0;
  const keyword = await upsertKeywordRecord({ term: keywordTerm, country, language, userId });
  const rows = regions.slice(0, MAX_REGIONS);
  await prisma.$transaction(
    rows.map((region) =>
      prisma.trendRegion.upsert({
        where: {
          keywordId_regionName_countryCode: {
            keywordId: keyword.id,
            regionName: region.regionName,
            countryCode: country,
          },
        },
        update: {
          interestScore: Number(region.interestScore),
          regionCode: region.regionCode || null,
          source,
          collectedAt: new Date(),
        },
        create: {
          keywordId: keyword.id,
          regionName: region.regionName,
          regionCode: region.regionCode || null,
          interestScore: Number(region.interestScore),
          countryCode: country,
          source,
        },
      }),
    ),
  );
  return rows.length;
}

export async function saveRelated({ userId, keywordTerm, country, language, buckets, topics = false, source }) {
  const keyword = await upsertKeywordRecord({ term: keywordTerm, country, language, userId });
  const rows = [];
  for (const [kind, items] of Object.entries(buckets || {})) {
    const queryType = kind.toUpperCase();
    for (const item of (items || []).slice(0, MAX_RELATED)) {
      if (!item?.label) continue;
      rows.push({
        keywordId: keyword.id,
        label: item.label,
        queryType,
        score: Number.isFinite(Number(item.score)) ? Number(item.score) : null,
        topicId: topics ? item.topicId || null : null,
        countryCode: country,
        source,
      });
    }
  }
  if (!rows.length) return 0;

  if (topics) {
    await prisma.$transaction(
      rows.map((row) =>
        prisma.relatedTopic.upsert({
          where: {
            keywordId_topic_topicType_countryCode: {
              keywordId: row.keywordId,
              topic: row.label,
              topicType: row.queryType,
              countryCode: row.countryCode,
            },
          },
          update: { score: row.score, topicId: row.topicId, source: row.source, collectedAt: new Date() },
          create: {
            keywordId: row.keywordId,
            topic: row.label,
            topicType: row.queryType,
            topicId: row.topicId,
            score: row.score,
            countryCode: row.countryCode,
            source: row.source,
          },
        }),
      ),
    );
  } else {
    await prisma.$transaction(
      rows.map((row) =>
        prisma.relatedQuery.upsert({
          where: {
            keywordId_query_queryType_countryCode: {
              keywordId: row.keywordId,
              query: row.label,
              queryType: row.queryType,
              countryCode: row.countryCode,
            },
          },
          update: { score: row.score, source: row.source, collectedAt: new Date() },
          create: {
            keywordId: row.keywordId,
            query: row.label,
            queryType: row.queryType,
            score: row.score,
            countryCode: row.countryCode,
            source: row.source,
          },
        }),
      ),
    );
  }
  return rows.length;
}

async function persistBestEffort(task) {
  try {
    return { stored: await task(), storageWarning: null };
  } catch (error) {
    return { stored: 0, storageWarning: "Trends data was fetched but could not be saved to your history." };
  }
}

export async function fetchInterest({ userId, body, compare = false, timeoutMs }) {
  const input = validateTrendsInput(body, compare ? { minKeywords: 2 } : {});
  const payload = servicePayload(input);
  let response;
  try {
    response = await callTrendsService(compare ? "/compare" : "/interest", { body: payload, timeoutMs });
  } catch (error) {
    await recordCollection({
      userId,
      keyword: input.keywords.join(", "),
      countryCode: input.country,
      status: "failed",
      source: "trends_service",
      errorMessage: String(error?.message || "").slice(0, 500),
    });
    throw error;
  }
  const saved = await persistBestEffort(() =>
    saveInterestSeries({
      userId,
      keywords: input.keywords,
      country: input.country,
      language: input.language,
      series: response.data?.series || {},
    }),
  );
  await recordCollection({
    userId,
    keyword: input.keywords.join(", "),
    countryCode: input.country,
    status: "completed",
    source: response.provider,
  });
  return {
    ...response,
    data: {
      ...response.data,
      timeframe: input.timeframe,
      language: input.language,
      source: response.source,
    },
    stored: saved.stored,
    storageWarning: saved.storageWarning,
  };
}

export async function fetchRegions({ userId, body }) {
  const input = validateTrendsInput(body);
  let response;
  try {
    response = await callTrendsService("/regions", { body: servicePayload(input) });
  } catch (error) {
    await recordCollection({
      userId,
      keyword: input.keywords[0],
      countryCode: input.country,
      status: "failed",
      source: "trends_service",
      errorMessage: String(error?.message || "").slice(0, 500),
    });
    throw error;
  }
  const saved = await persistBestEffort(() =>
    saveRegions({
      userId,
      keywordTerm: input.keywords[0],
      country: input.country,
      language: input.language,
      regions: response.data?.regions || [],
      source: response.provider,
    }),
  );
  await recordCollection({
    userId,
    keyword: input.keywords[0],
    countryCode: input.country,
    status: "completed",
    source: response.provider,
  });
  return { ...response, data: { ...response.data, timeframe: input.timeframe }, stored: saved.stored, storageWarning: saved.storageWarning };
}

export async function fetchRelated({ userId, body, topics = false, timeoutMs }) {
  const input = validateTrendsInput(body);
  let response;
  try {
    response = await callTrendsService(topics ? "/related-topics" : "/related-queries", {
      body: servicePayload(input),
      timeoutMs,
    });
  } catch (error) {
    await recordCollection({
      userId,
      keyword: input.keywords[0],
      countryCode: input.country,
      status: "failed",
      source: "trends_service",
      errorMessage: String(error?.message || "").slice(0, 500),
    });
    throw error;
  }
  const buckets = response.data?.related?.[input.keywords[0]] || {};
  const saved = await persistBestEffort(() =>
    saveRelated({
      userId,
      keywordTerm: input.keywords[0],
      country: input.country,
      language: input.language,
      buckets,
      topics,
      source: response.provider,
    }),
  );
  await recordCollection({
    userId,
    keyword: input.keywords[0],
    countryCode: input.country,
    status: "completed",
    source: response.provider,
  });
  return {
    ...response,
    data: { ...response.data, related: { [input.keywords[0]]: buckets }, timeframe: input.timeframe },
    stored: saved.stored,
    storageWarning: saved.storageWarning,
  };
}

export async function fetchSuggestions({ userId, body }) {
  const input = validateTrendsInput(body, { maxKeywords: 1 });
  const response = await callTrendsService("/suggestions", {
    body: { keyword: input.keywords[0], country: input.country, language: trendsLanguage(input.language) },
  });
  return { ...response, data: { ...response.data, language: input.language } };
}

export async function fetchTrending({ userId, country, language = "en" }) {
  const code = String(country || "US").toUpperCase();
  if (!isTrendsMarket(code)) throw new Error("Choose a supported Trends market.");
  if (!isKnownLanguage(language)) throw new Error("Choose a supported language.");
  const response = await callTrendsService("/trending", {
    method: "GET",
    query: { country: code, language: trendsLanguage(language) },
  });
  return { ...response, userId };
}

export async function storedTrendsForKeyword({ userId, term, country, language }) {
  const clean = normalizeTerm(term);
  if (!clean) throw new Error("Provide a keyword.");
  const keyword = await findKeywordRecord({ term: clean, country, language, userId });
  if (!keyword) {
    return {
      found: false,
      term: clean,
      country,
      language,
      series: [],
      regions: [],
      relatedQueries: [],
      relatedTopics: [],
      notice: "No stored Trends data for this keyword yet. Run a lookup to collect it.",
    };
  }
  const [series, regions, relatedQueries, relatedTopics] = await Promise.all([
    prisma.keywordTrend.findMany({
      where: { keywordId: keyword.id, source: TRENDS_PROVIDER_SOURCE },
      orderBy: { period: "asc" },
      take: 1000,
    }),
    prisma.trendRegion.findMany({
      where: { keywordId: keyword.id, countryCode: country },
      orderBy: { interestScore: "desc" },
      take: MAX_REGIONS,
    }),
    prisma.relatedQuery.findMany({
      where: { keywordId: keyword.id, countryCode: country },
      orderBy: [{ queryType: "asc" }, { score: "desc" }],
      take: 100,
    }),
    prisma.relatedTopic.findMany({
      where: { keywordId: keyword.id, countryCode: country },
      orderBy: [{ topicType: "asc" }, { score: "desc" }],
      take: 100,
    }),
  ]);
  return {
    found: true,
    keywordId: keyword.id,
    term: keyword.term,
    country: keyword.country,
    language: keyword.language,
    series: series.map((row) => ({ date: row.period.toISOString(), value: row.value })),
    regions,
    relatedQueries,
    relatedTopics,
    notice: "Stored Trends data. Interest values are relative indices (0–100), not search volume.",
  };
}

export async function trendsHistory({ userId, limit = 20, offset = 0 }) {
  const take = Math.min(Math.max(Number(limit) || 20, 1), 100);
  const skip = Math.max(Number(offset) || 0, 0);
  const where = userId ? { userId } : { userId: null };
  const [rows, total] = await Promise.all([
    prisma.trendCollection.findMany({ where, orderBy: { collectedAt: "desc" }, take, skip }),
    prisma.trendCollection.count({ where }),
  ]);
  return {
    collections: rows,
    pagination: { total, limit: take, offset: skip, hasMore: skip + rows.length < total },
  };
}
