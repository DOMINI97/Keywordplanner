import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { csvCell, mapExportRow, parseExportParams, toCsv, toXlsx, EXPORT_COLUMNS, EXPORT_NOTICE } from "../lib/export";

describe("csvCell", () => {
  it("passes plain values through and escapes quotes, commas, and newlines", () => {
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell(1234)).toBe("1234");
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell("line\nbreak")).toBe('"line\nbreak"');
  });
});

describe("toCsv", () => {
  it("writes a header row and one line per record", () => {
    const csv = toCsv(
      [
        { term: "running shoes", search_volume: 1200 },
        { term: "hiking, boots", search_volume: "" },
      ],
      ["term", "search_volume"],
    );
    expect(csv.split("\r\n")).toEqual([
      "term,search_volume",
      "running shoes,1200",
      '"hiking, boots",',
    ]);
  });
});

describe("mapExportRow", () => {
  it("flattens a stored keyword row with honest source labels", () => {
    const row = mapExportRow({
      term: "running shoes",
      country: "US",
      language: "en",
      searchVolume: 1200,
      searchVolumeSource: "verified",
      freshness: { search_volume: { state: "stale", capturedAt: "2026-01-01" } },
      competition: "LOW",
      competitionIndex: 12,
      interestIndex: 45,
      bidLow: 10,
      bidHigh: 20,
      collections: [{ name: "Spring list" }],
      projects: [{ name: "Blog" }],
      notes: "Comparison post angle",
      tags: ["quick win", "content idea"],
      lastUpdated: "2026-02-02T10:00:00.000Z",
    });
    expect(Object.keys(row)).toEqual(EXPORT_COLUMNS);
    expect(row).toMatchObject({
      term: "running shoes",
      search_volume: 1200,
      volume_source: "Verified source metric",
      volume_freshness: "stale",
      competition: "LOW",
      competition_index: 12,
      interest_index: 45,
      bid_low: 10,
      bid_high: 20,
      collections: "Spring list",
      projects: "Blog",
      notes: "Comparison post angle",
      tags: "quick win; content idea",
    });
  });

  it("leaves notes and tags empty for scopes without project link metadata", () => {
    const row = mapExportRow({ term: "quiet term", country: "US", language: "en", freshness: {} });
    expect(row.notes).toBe("");
    expect(row.tags).toBe("");
  });

  it("marks never-captured volume as unavailable, not zero", () => {
    const row = mapExportRow({ term: "quiet term", country: "US", language: "en", freshness: {} });
    expect(row.search_volume).toBe("");
    expect(row.volume_source).toBe("unavailable");
    expect(row.volume_freshness).toBe("missing");
    expect(row.last_updated).toBe("");
  });
});

describe("parseExportParams", () => {
  it("defaults to the whole database as CSV and validates scoped exports", () => {
    expect(parseExportParams({})).toEqual({ scope: "database", format: "csv", id: undefined, query: undefined, country: undefined, language: undefined });
    expect(() => parseExportParams({ scope: "collection" })).toThrow("Select the collection or project to export.");
    expect(() => parseExportParams({ scope: "project", format: "xlsx", id: "p1" })).not.toThrow();
    const parsed = parseExportParams({ scope: "project", format: "json", id: "p1" });
    expect(parsed.format).toBe("json");
    expect(parsed.scope).toBe("project");
    expect(parseExportParams({ scope: "project", format: "xlsx", id: "p1" }).format).toBe("xlsx");
    expect(parseExportParams({ format: "pdf" }).format).toBe("csv");
  });
});

describe("toXlsx", () => {
  it("writes a real workbook with a data sheet and an About sheet", async () => {
    const rows = [
      mapExportRow({
        term: "running shoes",
        country: "US",
        language: "en",
        searchVolume: 1200,
        searchVolumeSource: "verified",
        freshness: { search_volume: { state: "fresh", capturedAt: "2026-01-01" } },
        notes: "Comparison post angle",
        tags: ["quick win"],
        lastUpdated: "2026-02-02T10:00:00.000Z",
      }),
    ];
    const buffer = await toXlsx(rows, EXPORT_COLUMNS, { scope: "project" });

    // ZIP magic bytes: a real .xlsx container, not a renamed CSV.
    expect(buffer[0]).toBe(0x50);
    expect(buffer[1]).toBe(0x4b);

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer);
    const sheet = workbook.getWorksheet("Keywords");
    expect(sheet.getRow(1).values.slice(1)).toEqual(EXPORT_COLUMNS);
    expect(sheet.getRow(2).getCell(1).value).toBe("running shoes");
    expect(sheet.getRow(2).getCell(EXPORT_COLUMNS.indexOf("notes") + 1).value).toBe("Comparison post angle");
    expect(sheet.getRow(2).getCell(EXPORT_COLUMNS.indexOf("tags") + 1).value).toBe("quick win");

    const about = workbook.getWorksheet("About");
    expect(about.getCell("A4").value).toBe("Notice");
    expect(String(about.getCell("B4").value)).toMatch(/nothing is estimated/i);
  });
});

describe("export honesty", () => {
  it("documents that exports never estimate", () => {
    expect(EXPORT_NOTICE).toMatch(/nothing is estimated/i);
  });
});
