import { prisma } from "./db";
import { normalizeTerm } from "./keywords";
import { isKnownMarket } from "./markets";
import { summarizeTermMetrics } from "./metrics";
import { estimateSearchVolume } from "./estimate";

export const MAX_NOTE_LENGTH = 2000;
export const MAX_TAGS = 20;
export const MAX_TAG_LENGTH = 40;

// Notes are free text. Empty input clears the note (stored as null).
export function normalizeNote(input) {
  const note = String(input ?? "").trim();
  if (note.length > MAX_NOTE_LENGTH) {
    throw new Error(`Enter notes of ${MAX_NOTE_LENGTH} characters or fewer.`);
  }
  return note || null;
}

// Tags accept a comma-separated string (UI) or an array, and are stored
// lowercase, whitespace-collapsed and de-duplicated so filtering is stable.
export function normalizeTags(input) {
  const raw = Array.isArray(input) ? input : String(input ?? "").split(",");
  const seen = new Set();
  const tags = [];
  for (const entry of raw) {
    const tag = String(entry ?? "").trim().replace(/\s+/g, " ").toLowerCase();
    if (!tag) continue;
    if (tag.length > MAX_TAG_LENGTH) {
      throw new Error(`Enter tags of ${MAX_TAG_LENGTH} characters or fewer.`);
    }
    if (!/^[a-z0-9][a-z0-9 _-]*$/.test(tag)) {
      throw new Error("Enter tags using letters, numbers, spaces, hyphens or underscores.");
    }
    if (seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
    if (tags.length > MAX_TAGS) {
      throw new Error(`Select at most ${MAX_TAGS} tags per keyword.`);
    }
  }
  return tags;
}

// Update the research metadata for one saved keyword in one project. Only
// fields present in the request are touched, so a tags-only edit never clears
// the note and vice versa.
export async function updateProjectKeywordMeta({ projectId, keywordId, notes, tags, userId }) {
  if (!projectId) throw new Error("Select a project.");
  if (!keywordId) throw new Error("Select a keyword.");
  if (userId) {
    const project = await prisma.project.findFirst({ where: { id: projectId, userId }, select: { id: true } });
    if (!project) throw new Error("Project not found.");
  }
  const data = {};
  if (notes !== undefined) data.notes = normalizeNote(notes);
  if (tags !== undefined) data.tags = normalizeTags(tags);
  if (Object.keys(data).length === 0) throw new Error("Provide notes or tags to update.");
  const existing = await prisma.projectKeyword.findUnique({
    where: { projectId_keywordId: { projectId, keywordId } },
    select: { id: true },
  });
  if (!existing) throw new Error("Select a keyword that is saved in this project.");
  return prisma.projectKeyword.update({
    where: { projectId_keywordId: { projectId, keywordId } },
    data,
    select: { notes: true, tags: true },
  });
}

export async function listProjects({ userId } = {}) {
  return prisma.project.findMany({
    where: userId ? { userId } : {},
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
    keywordDifficulty: unwrap(summary.keywordDifficulty),
    bidLow: unwrap(summary.bidLow),
    bidHigh: unwrap(summary.bidHigh),
    saved: entry.saved,
    notes: entry.notes ?? null,
    tags: entry.tags ?? [],
    savedAt: entry.createdAt,
    lastUpdated: entry.keyword.updatedAt,
  };
  if (!base.searchVolumeSource) {
    base.volumeEstimate = estimateSearchVolume(entry.keyword.metrics);
  }
  return base;
}

export async function listProjectKeywords(projectId, { userId } = {}) {
  if (!projectId) throw new Error("Select a project.");
  const project = await prisma.project.findFirst({ where: { id: projectId, ...(userId ? { userId } : {}) }, select: { id: true, name: true } });
  if (!project) throw new Error("Project not found.");
  const links = await prisma.projectKeyword.findMany({
    where: { projectId },
    orderBy: { createdAt: "desc" },
    include: { keyword: { include: { metrics: true } } },
  });
  return links.map(projectKeywordRow);
}

export async function listSavedKeywords({ userId } = {}) {
  const links = await prisma.projectKeyword.findMany({
    where: { saved: true, ...(userId ? { project: { userId } } : {}) },
    orderBy: { createdAt: "desc" },
    include: {
      keyword: { include: { metrics: true } },
      project: { select: { id: true, name: true } },
    },
  });
  const tagCounts = new Map();
  for (const entry of links) {
    for (const tag of entry.tags || []) {
      tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
    }
  }
  return {
    keywords: links.map((entry) => ({
      ...projectKeywordRow(entry),
      project: entry.project,
    })),
    // Tag vocabulary for the filter UI, most-used first.
    tags: [...tagCounts.entries()]
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag)),
    notice: "Saved keywords are ProjectKeyword rows with saved set to true. Notes and tags are research metadata on the project link; removing a keyword from a project keeps the stored keyword itself.",
  };
}

export async function removeProjectKeywords(projectId, keywordIds, { userId } = {}) {
  const ids = [...new Set(Array.isArray(keywordIds) ? keywordIds.filter(Boolean) : [])];
  if (!projectId) throw new Error("Select a project.");
  if (ids.length === 0) throw new Error("Select at least one keyword.");
  if (userId) {
    const project = await prisma.project.findFirst({ where: { id: projectId, userId }, select: { id: true } });
    if (!project) throw new Error("Project not found.");
  }
  const result = await prisma.projectKeyword.deleteMany({ where: { projectId, keywordId: { in: ids } } });
  if (result.count === 0) throw new Error("None of the selected keywords belong to this project.");
  return result.count;
}

export async function createProjectRecord({ name, description, market = "US", userId }) {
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
      userId: userId || null,
    },
  });
}
