// Export engine: turns stored research rows into flat CSV/JSON records.
// Only stored data is exported — nothing is fetched or estimated here, and
// every row keeps the source labels that make each metric's provenance plain.

import { listKeywordDatabase } from "./database";
import { collectionKeywords } from "./database";
import { listProjectKeywords } from "./projects";
import { labelSource } from "./sources";
import ExcelJS from "exceljs";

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
  "dataforseo_difficulty",
  "interest_index",
  "bid_low",
  "bid_high",
  "collections",
  "projects",
  "notes",
  "tags",
  "last_updated",
];

export const EXPORT_NOTICE =
  "Exported rows contain only stored data with its source labels. Empty metric cells mean the metric was never captured; nothing is estimated during export.";

// Presentation-only widths for the XLSX worksheet; they never change values.
const XLSX_COLUMN_WIDTHS = {
  term: 34,
  country: 10,
  language: 10,
  search_volume: 20,
  volume_source: 28,
  volume_freshness: 18,
  volume_estimate_min: 22,
  volume_estimate_max: 22,
  volume_estimate_confidence: 18,
  competition: 14,
  competition_index: 18,
  dataforseo_difficulty: 22,
  interest_index: 14,
  bid_low: 12,
  bid_high: 12,
  collections: 26,
  projects: 26,
  notes: 44,
  tags: 30,
  last_updated: 24,
};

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
    dataforseo_difficulty: row.keywordDifficulty ?? "",
    interest_index: row.interestIndex ?? "",
    bid_low: row.bidLow ?? "",
    bid_high: row.bidHigh ?? "",
    collections: (row.collections || []).map((collection) => collection.name).join("; "),
    projects: (row.projects || []).map((project) => project.name).join("; "),
    // Notes and tags are project-link research metadata: present for project
    // exports, empty for database/collection scopes that have no link context.
    notes: row.notes ?? "",
    tags: (row.tags || []).join("; "),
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

// Excel workbook with a data sheet and an "About" sheet that explains empty
// cells and the estimate columns. Values are written exactly as exported.
export async function toXlsx(rows, columns = EXPORT_COLUMNS, meta = {}) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "KeywordLab";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet("Keywords", { views: [{ state: "frozen", ySplit: 1 }] });
  sheet.columns = columns.map((column) => ({
    header: column,
    key: column,
    width: XLSX_COLUMN_WIDTHS[column] || 18,
  }));
  for (const row of rows) {
    sheet.addRow(row);
  }
  sheet.getRow(1).font = { bold: true };
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };

  const about = workbook.addWorksheet("About");
  about.columns = [{ width: 28 }, { width: 100 }];
  about.addRows([
    ["KeywordLab export", `Scope: ${meta.scope || "database"}`],
    ["Generated", new Date().toISOString()],
    ["Rows", rows.length],
    ["Notice", EXPORT_NOTICE],
    ["Empty cells", "The metric was never captured. KeywordLab does not estimate or fabricate values during export."],
    ["Volume estimates", "volume_estimate_min/max/confidence come from the documented Trends calibration and are labelled very_low confidence; they are not verified search volume."],
    ["Notes and tags", "Project-link research metadata. Empty for database and collection scopes, which have no project link."],
  ]);
  about.getColumn(1).font = { bold: true };

  const buffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(buffer);
}

export function parseExportParams({ scope, format, id, query, country, language } = {}) {
  const cleanScope = ["database", "collection", "project"].includes(scope) ? scope : "database";
  const cleanFormat = ["csv", "json", "xlsx"].includes(format) ? format : "csv";
  if ((cleanScope === "collection" || cleanScope === "project") && !id) {
    throw new Error("Select the collection or project to export.");
  }
  return { scope: cleanScope, format: cleanFormat, id, query, country, language };
}

export async function collectExportRows({ scope, id, query, country, language, limit = EXPORT_LIMIT, userId } = {}) {
  const cap = Math.min(Math.max(Number(limit) || EXPORT_LIMIT, 1), EXPORT_LIMIT);
  if (scope === "collection") {
    const { keywords } = await collectionKeywords(id, { userId });
    return keywords.slice(0, cap);
  }
  if (scope === "project") {
    const keywords = await listProjectKeywords(id, { userId });
    return keywords.slice(0, cap);
  }
  // Database scope: paginate listKeywordDatabase (200 per call) up to the cap.
  const rows = [];
  const pageSize = 200;
  for (let offset = 0; offset < cap; offset += pageSize) {
    const page = await listKeywordDatabase({ query, country, language, limit: pageSize, offset, userId });
    rows.push(...page.keywords);
    if (page.keywords.length < pageSize) break;
  }
  return rows.slice(0, cap);
}

export async function buildExport({ scope, format, id, query, country, language, userId } = {}) {
  const params = parseExportParams({ scope, format, id, query, country, language });
  const stored = await collectExportRows({ ...params, userId });
  const rows = stored.map(mapExportRow);
  if (params.format === "json") {
    return {
      filename: `keywordlab-${params.scope}-${new Date().toISOString().slice(0, 10)}.json`,
      contentType: "application/json",
      body: JSON.stringify({ notice: EXPORT_NOTICE, scope: params.scope, count: rows.length, rows }, null, 2),
    };
  }
  if (params.format === "xlsx") {
    return {
      filename: `keywordlab-${params.scope}-${new Date().toISOString().slice(0, 10)}.xlsx`,
      contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      body: await toXlsx(rows, EXPORT_COLUMNS, { scope: params.scope }),
    };
  }
  return {
    filename: `keywordlab-${params.scope}-${new Date().toISOString().slice(0, 10)}.csv`,
    contentType: "text/csv; charset=utf-8",
    body: toCsv(rows),
  };
}
