import { prisma } from "./db";
import { isKnownMarket } from "./markets";
import { estimateSearchVolume } from "./estimate";

export async function listKeywords({ query = "", country = "", language = "", limit = 100, offset = 0 } = {}) {
  const where = {};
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
  const keywords = await prisma.keyword.findMany({
    where,
    orderBy: { updatedAt: "desc" },
    include: { metrics: true },
    take: Math.min(Math.max(Number(limit) || 100, 1), 200),
    skip: Math.max(Number(offset) || 0, 0),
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

export function normalizeTerm(term) {
  return String(term || "").trim().replace(/\s+/g, " ").toLowerCase();
}

export async function createKeywordRecord({ term, country = "US", language = "en", projectId }) {
  const clean = normalizeTerm(term);
  if (clean.length < 2 || clean.length > 120) {
    throw new Error("Enter a keyword between 2 and 120 characters.");
  }
  if (!isKnownMarket(country)) {
    throw new Error("Choose a supported market.");
  }

  const keyword = await prisma.keyword.upsert({
    where: { term_language_country: { term: clean, language, country } },
    update: {},
    create: { term: clean, language, country },
  });

  if (projectId) {
    // Adding a keyword to a project is the act of saving it into a research
    // list — keep `saved` true so the Overview "Saved keywords" stat reflects it.
    await prisma.projectKeyword.upsert({
      where: { projectId_keywordId: { projectId, keywordId: keyword.id } },
      update: { saved: true },
      create: { projectId, keywordId: keyword.id, saved: true },
    });
  }

  await prisma.keywordResearchJob.create({
    data: {
      projectId: projectId || null,
      query: clean,
      market: country,
      status: "stored",
      provider: null,
      error: "No keyword-volume provider is configured. The term was saved without search volume.",
    },
  });

  return keyword;
}

// Bulk removal from the database. Cascades delete metrics, SERP snapshots,
// trend points, collection and project memberships (schema onDelete rules).
export async function deleteKeywords(ids) {
  const unique = [...new Set(Array.isArray(ids) ? ids.filter(Boolean) : [])];
  if (unique.length === 0) {
    throw new Error("Select at least one keyword to remove.");
  }
  const result = await prisma.keyword.deleteMany({ where: { id: { in: unique } } });
  if (result.count === 0) {
    throw new Error("None of the selected keywords are stored.");
  }
  return result.count;
}
