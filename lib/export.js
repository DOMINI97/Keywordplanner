// Export engine: turns stored research rows into flat CSV/JSON records.
// Only stored data is exported — nothing is fetched or estimated here, and
// every row keeps the source labels that make each metric's provenance plain.

import { listKeywordDatabase } from "./database";
import { collectionKeywords } from "./database";
import { listProjectKeywords } from "./projects";
import { labelSource } from "./sources";

export const EXPORT_LIMIT = 1000;

export const EXPORT_COLUMNS = [
  "term",
  "country",
  "language",
  "search_volume",
  "volume_source",
  "volume_freshness",
  "volume_estimate_min",
  "volume_estimate_max",
  "volume_estimate_confidence",
  "competition",
  "competition_index",
  "interest_index",
  "bid_low",
  "bid_high",
  "collections",
  "projects",
  "last_updated",
];

export const EXPORT_NOTICE =
  "Exported rows contain only stored data with its source labels. Empty metric cells mean the metric was never captured; nothing is estimated during export.";

export function mapExportRow(row) {
  const volumeFreshness = row.freshness?.search_volume?.state ?? "missing";
  const estimate = row.volumeEstimate && row.volumeEstimate.state === "estimated" ? row.volumeEstimate : null;
  return {
    term: row.term,
    country: row.country,
    language: row.language,
    search_volume: row.searchVolume ?? "",
    volume_source: row.searchVolumeSource ? labelSource(row.searchVolumeSource) : "unavailable",
    volume_freshness: volumeFreshness,
    volume_estimate_min: estimate ? estimate.range.min : "",
    volume_estimate_max: estimate ? estimate.range.max : "",
    volume_estimate_confidence: estimate ? estimate.confidence : "",
    competition: row.competition ?? "",
    competition_index: row.competitionIndex ?? "",
    interest_index: row.interestIndex ?? "",
    bid_low: row.bidLow ?? "",
    bid_high: row.bidHigh ?? "",
    collections: (row.collections || []).map((collection) => collection.name).join("; "),
    projects: (row.projects || []).map((project) => project.name).join("; "),
    last_updated: row.lastUpdated ? new Date(row.lastUpdated).toISOString() : "",
  };
}

export function csvCell(value) {
  const text = value === null || value === undefined ? "" : String(value);
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function toCsv(rows, columns = EXPORT_COLUMNS) {
  const header = columns.join(",");
  const lines = rows.map((row) => columns.map((column) => csvCell(row[column])).join(","));
  return [header, ...lines].join("\r\n");
}

export function parseExportParams({ scope, format, id, query, country, language } = {}) {
  const cleanScope = ["database", "collection", "project"].includes(scope) ? scope : "database";
  const cleanFormat = format === "csv" || format === "json" ? format : "csv";
  if ((cleanScope === "collection" || cleanScope === "project") && !id) {
    throw new Error("Select the collection or project to export.");
  }
  return { scope: cleanScope, format: cleanFormat, id, query, country, language };
}

export async function collectExportRows({ scope, id, query, country, language, limit = EXPORT_LIMIT } = {}) {
  const cap = Math.min(Math.max(Number(limit) || EXPORT_LIMIT, 1), EXPORT_LIMIT);
  if (scope === "collection") {
    const { keywords } = await collectionKeywords(id);
    return keywords.slice(0, cap);
  }
  if (scope === "project") {
    const keywords = await listProjectKeywords(id);
    return keywords.slice(0, cap);
  }
  // Database scope: paginate listKeywordDatabase (200 per call) up to the cap.
  const rows = [];
  const pageSize = 200;
  for (let offset = 0; offset < cap; offset += pageSize) {
    const page = await listKeywordDatabase({ query, country, language, limit: pageSize, offset });
    rows.push(...page.keywords);
    if (page.keywords.length < pageSize) break;
  }
  return rows.slice(0, cap);
}

export async function buildExport({ scope, format, id, query, country, language } = {}) {
  const params = parseExportParams({ scope, format, id, query, country, language });
  const stored = await collectExportRows(params);
  const rows = stored.map(mapExportRow);
  if (params.format === "json") {
    return {
      filename: `keywordlab-${params.scope}-${new Date().toISOString().slice(0, 10)}.json`,
      contentType: "application/json",
      body: JSON.stringify({ notice: EXPORT_NOTICE, scope: params.scope, count: rows.length, rows }, null, 2),
    };
  }
  return {
    filename: `keywordlab-${params.scope}-${new Date().toISOString().slice(0, 10)}.csv`,
    contentType: "text/csv; charset=utf-8",
    body: toCsv(rows),
  };
}
