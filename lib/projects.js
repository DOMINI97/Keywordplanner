import { prisma } from "./db";
import { normalizeTerm } from "./keywords";
import { isKnownMarket } from "./markets";
import { summarizeTermMetrics } from "./metrics";
import { estimateSearchVolume } from "./estimate";

export async function listProjects() {
  return prisma.project.findMany({
    orderBy: { updatedAt: "desc" },
    include: { _count: { select: { keywords: true } } },
  });
}

// Same summary shape as listKeywordDatabase rows, so exports and tables can
// treat every scope identically.
function projectKeywordRow(entry) {
  const summary = summarizeTermMetrics(entry.keyword.metrics);
  const unwrap = (candidate) => (candidate ? candidate.value : null);
  const base = {
    id: entry.keyword.id,
    term: entry.keyword.term,
    country: entry.keyword.country,
    language: entry.keyword.language,
    searchVolume: summary.searchVolume ? summary.searchVolume.value : null,
    searchVolumeSource: summary.searchVolume?.source ?? null,
    competition: unwrap(summary.competition),
    competitionIndex: unwrap(summary.competitionIndex),
    interestIndex: unwrap(summary.interestIndex),
    bidLow: unwrap(summary.bidLow),
    bidHigh: unwrap(summary.bidHigh),
    saved: entry.saved,
    savedAt: entry.createdAt,
    lastUpdated: entry.keyword.updatedAt,
  };
  if (!base.searchVolumeSource) {
    base.volumeEstimate = estimateSearchVolume(entry.keyword.metrics);
  }
  return base;
}

export async function listProjectKeywords(projectId) {
  if (!projectId) throw new Error("Select a project.");
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { id: true, name: true } });
  if (!project) throw new Error("Project not found.");
  const links = await prisma.projectKeyword.findMany({
    where: { projectId },
    orderBy: { createdAt: "desc" },
    include: { keyword: { include: { metrics: true } } },
  });
  return links.map(projectKeywordRow);
}

export async function listSavedKeywords() {
  const links = await prisma.projectKeyword.findMany({
    where: { saved: true },
    orderBy: { createdAt: "desc" },
    include: {
      keyword: { include: { metrics: true } },
      project: { select: { id: true, name: true } },
    },
  });
  return {
    keywords: links.map((entry) => ({
      ...projectKeywordRow(entry),
      project: entry.project,
    })),
    notice: "Saved keywords are ProjectKeyword rows with saved set to true. Removing a keyword from a project keeps the stored keyword itself.",
  };
}

export async function removeProjectKeywords(projectId, keywordIds) {
  const ids = [...new Set(Array.isArray(keywordIds) ? keywordIds.filter(Boolean) : [])];
  if (!projectId) throw new Error("Select a project.");
  if (ids.length === 0) throw new Error("Select at least one keyword.");
  const result = await prisma.projectKeyword.deleteMany({ where: { projectId, keywordId: { in: ids } } });
  if (result.count === 0) throw new Error("None of the selected keywords belong to this project.");
  return result.count;
}

export async function createProjectRecord({ name, description, market = "US" }) {
  const clean = String(name || "").trim();
  if (clean.length < 2 || clean.length > 80) {
    throw new Error("Project name must be between 2 and 80 characters.");
  }
  if (!isKnownMarket(market)) {
    throw new Error("Choose a supported market.");
  }
  return prisma.project.create({
    data: {
      name: clean,
      description: description ? String(description).slice(0, 500) : null,
      market,
    },
  });
}
