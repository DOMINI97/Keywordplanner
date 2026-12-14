import { prisma } from "./db";
import { isKnownMarket } from "./markets";
import { estimateSearchVolume } from "./estimate";
import { normalizePagination } from "./pagination";
import { GUEST_KEYWORD_LIMIT, guestLimitError, guestUsageFromCount } from "./guest";

// Every keyword row belongs either to one account (userId) or, during the free
// trial, to one hashed client IP (guestIpHash). Rows with both null are legacy
// data from before accounts existed and are adopted by the first account that
// registers; they are never shown to guests or later accounts.
export function keywordScope(userId, extra = {}, guestIpHash = null) {
  if (userId) return { ...extra, userId };
  if (guestIpHash) return { ...extra, userId: null, guestIpHash };
  return { ...extra, userId: null, guestIpHash: null };
}

export function keywordIdentityWhere({ term, language, country, userId, guestIpHash }) {
  if (userId) {
    return { term_language_country_userId: { term, language, country, userId } };
  }
  if (guestIpHash) {
    return { term_language_country_guestIpHash: { term, language, country, guestIpHash } };
  }
  return { term_language_country_userId: { term, language, country, userId: null } };
}

export async function findKeywordRecord({ term, country, language, userId, guestIpHash, include }) {
  return prisma.keyword.findFirst({
    where: keywordScope(userId, { term, language, country }, guestIpHash),
    ...(include ? { include } : {}),
  });
}

// Upsert without ever crossing account or guest-IP boundaries: a keyword saved
// by one visitor is never reused by another.
export async function upsertKeywordRecord({ term, country, language, userId, guestIpHash }) {
  if (userId) {
    return prisma.keyword.upsert({
      where: { term_language_country_userId: { term, language, country, userId } },
      update: {},
      create: { term, language, country, userId },
    });
  }
  if (guestIpHash) {
    const existing = await prisma.keyword.findFirst({
      where: { term, language, country, userId: null, guestIpHash },
    });
    if (existing) return existing;
    return prisma.keyword.create({ data: { term, language, country, guestIpHash } });
  }
  const existing = await prisma.keyword.findFirst({ where: { term, language, country, userId: null, guestIpHash: null } });
  if (existing) return existing;
  return prisma.keyword.create({ data: { term, language, country } });
}

function keywordWhere({ query = "", country = "", language = "", userId, guestIpHash } = {}) {
  const where = keywordScope(userId, {}, guestIpHash);
  const cleanQuery = String(query || "").trim();
  if (cleanQuery) {
    where.term = { contains: cleanQuery.replace(/\s+/g, " ").toLowerCase(), mode: "insensitive" };
  }
  if (country) {
    where.country = country;
  }
  if (language) {
    where.language = language;
  }
  return where;
}

export async function listKeywords({ query = "", country = "", language = "", limit = 100, offset = 0, userId, guestIpHash } = {}) {
  const where = keywordWhere({ query, country, language, userId, guestIpHash });
  const { limit: take, offset: skip } = normalizePagination({ limit, offset, defaultLimit: 100 });
  const keywords = await prisma.keyword.findMany({
    where,
    orderBy: { updatedAt: "desc" },
    include: { metrics: true },
    take,
    skip,
  });
  // Attach the low-confidence Trends calibration estimate only when no
  // verified volume exists; the estimate carries its own provenance.
  return keywords.map((keyword) => {
    const hasVerifiedVolume = keyword.metrics.some((metric) => metric.metricKind === "search_volume" && metric.source === "verified");
    return {
      ...keyword,
      volumeEstimate: hasVerifiedVolume ? null : estimateSearchVolume(keyword.metrics),
    };
  });
}

// Total rows for the same filters, so the Explorer can render pagination.
export async function countKeywords({ query = "", country = "", language = "", userId, guestIpHash } = {}) {
  return prisma.keyword.count({ where: keywordWhere({ query, country, language, userId, guestIpHash }) });
}

export function normalizeTerm(term) {
  return String(term || "").trim().replace(/\s+/g, " ").toLowerCase();
}

export async function createKeywordRecord({ term, country = "US", language = "en", projectId, userId, guestIpHash }) {
  const clean = normalizeTerm(term);
  if (clean.length < 2 || clean.length > 120) {
    throw new Error("Enter a keyword between 2 and 120 characters.");
  }
  if (!isKnownMarket(country)) {
    throw new Error("Choose a supported market.");
  }

  if (projectId && guestIpHash && !userId) {
    throw new Error("Sign in to add keywords to a project.");
  }

  if (projectId && userId) {
    const project = await prisma.project.findFirst({ where: { id: projectId, userId }, select: { id: true } });
    if (!project) throw new Error("Project not found.");
  }

  if (guestIpHash && !userId) {
    const existing = await prisma.keyword.findFirst({
      where: { term: clean, language, country, userId: null, guestIpHash },
      select: { id: true },
    });
    if (!existing) {
      const used = await prisma.keyword.count({ where: { userId: null, guestIpHash } });
      if (used >= GUEST_KEYWORD_LIMIT) throw guestLimitError(guestUsageFromCount(used));
    }
  }

  const keyword = await upsertKeywordRecord({ term: clean, country, language, userId, guestIpHash });

  if (projectId) {
    // Adding a keyword to a project is the act of saving it into a research
    // list — keep `saved` true so the Overview "Saved keywords" stat reflects it.
    await prisma.projectKeyword.upsert({
      where: { projectId_keywordId: { projectId, keywordId: keyword.id } },
      update: { saved: true },
      create: { projectId, keywordId: keyword.id, saved: true },
    });
  }

  // Guest saves stay anonymous: do not create account-scoped job history that
  // could later be adopted by a different account.
  if (userId) {
    await prisma.keywordResearchJob.create({
      data: {
        projectId: projectId || null,
        userId,
        query: clean,
        market: country,
        status: "stored",
        provider: null,
        error: "Keyword saved. Metrics are refreshed in the background after save.",
      },
    });
  }

  return keyword;
}

// Bulk removal from the database. Cascades delete metrics, SERP snapshots,
// trend points, collection and project memberships (schema onDelete rules).
// Scoped to one account or one guest IP.
export async function deleteKeywords(ids, { userId, guestIpHash } = {}) {
  const unique = [...new Set(Array.isArray(ids) ? ids.filter(Boolean) : [])];
  if (unique.length === 0) {
    throw new Error("Select at least one keyword to remove.");
  }
  const result = await prisma.keyword.deleteMany({ where: keywordScope(userId, { id: { in: unique } }, guestIpHash) });
  if (result.count === 0) {
    throw new Error("None of the selected keywords are stored.");
  }
  return result.count;
}

// Removes every keyword owned by one account or one guest IP. Owned/guest data
// only — never another account's rows and never legacy ownerless rows.
export async function deleteAllKeywords({ userId, guestIpHash } = {}) {
  if (!userId && !guestIpHash) throw new Error("Sign in to clear your keywords.");
  const result = await prisma.keyword.deleteMany({ where: keywordScope(userId, {}, guestIpHash) });
  return result.count;
}

// Clears research history for one keyword (SERP snapshots, metrics, trend
// points, and matching research jobs) while keeping the keyword itself saved.
export async function clearKeywordHistory({ keywordId, term, country, language, userId }) {
  if (!userId) throw new Error("Sign in to clear your history.");
  const keyword = keywordId
    ? await prisma.keyword.findFirst({ where: { id: keywordId, userId }, select: { id: true, term: true, country: true } })
    : await prisma.keyword.findFirst({
        where: { term: normalizeTerm(term), country, language, userId },
        select: { id: true, term: true, country: true },
      });
  if (!keyword) throw new Error("Keyword not found in your database.");

  const [serp, metrics, trends, jobs] = await prisma.$transaction([
    prisma.serpResult.deleteMany({ where: { keywordId: keyword.id } }),
    prisma.keywordMetric.deleteMany({ where: { keywordId: keyword.id } }),
    prisma.keywordTrend.deleteMany({ where: { keywordId: keyword.id } }),
    prisma.keywordResearchJob.deleteMany({ where: { query: keyword.term, market: keyword.country, userId } }),
  ]);
  return { keywordId: keyword.id, term: keyword.term, removed: { serp: serp.count, metrics: metrics.count, trends: trends.count, jobs: jobs.count } };
}

// Clears every history row for the signed-in account without deleting the
// keywords themselves.
export async function clearAllHistory({ userId }) {
  if (!userId) throw new Error("Sign in to clear your history.");
  const keywords = await prisma.keyword.findMany({ where: { userId }, select: { id: true } });
  const keywordIds = keywords.map((keyword) => keyword.id);
  const [serp, metrics, trends, jobs] = await prisma.$transaction([
    prisma.serpResult.deleteMany({ where: { keywordId: { in: keywordIds } } }),
    prisma.keywordMetric.deleteMany({ where: { keywordId: { in: keywordIds } } }),
    prisma.keywordTrend.deleteMany({ where: { keywordId: { in: keywordIds } } }),
    prisma.keywordResearchJob.deleteMany({ where: { userId } }),
  ]);
  return { keywords: keywordIds.length, removed: { serp: serp.count, metrics: metrics.count, trends: trends.count, jobs: jobs.count } };
}
