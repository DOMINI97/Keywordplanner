import { describe, expect, it } from "vitest";
import {
  parseUserSerpInput,
  validateImportRows,
  computeSerpChanges,
  analyzeTopPageRows,
  MAX_IMPORT_ROWS,
} from "@/lib/serp";
import {
  gscCredentials,
  isValidGscSiteUrl,
  buildSearchAnalyticsUrl,
  parseSearchAnalytics,
  isoDaysAgo,
} from "@/lib/providers/googleSearchConsole";
import {
  serpExternalCredentials,
  isValidSerpExternalEndpoint,
  normalizeExternalResults,
} from "@/lib/providers/serpExternal";
import { labelSerpSource } from "@/lib/sources";

describe("user SERP import parsing", () => {
  it("parses plain URLs", () => {
    const { rows, invalid } = parseUserSerpInput("https://example.com/a\nhttps://example.org/b");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ url: "https://example.com/a", position: null });
    expect(invalid).toHaveLength(0);
  });

  it("parses position prefixes and titles", () => {
    const { rows } = parseUserSerpInput("1. https://example.com/a | Best Title\n2) https://example.com/b - Other Title");
    expect(rows[0]).toMatchObject({ position: 1, url: "https://example.com/a", title: "Best Title" });
    expect(rows[1]).toMatchObject({ position: 2, url: "https://example.com/b", title: "Other Title" });
  });

  it("flags lines without URLs as invalid", () => {
    const { rows, invalid } = parseUserSerpInput("not a url\nhttps://example.com/ok");
    expect(rows).toHaveLength(1);
    expect(invalid).toEqual(["not a url"]);
  });

  it("caps imports at the configured maximum", () => {
    const text = Array.from({ length: MAX_IMPORT_ROWS + 10 }, (_, index) => `https://example.com/${index}`).join("\n");
    const { rows, invalid } = parseUserSerpInput(text);
    expect(rows).toHaveLength(MAX_IMPORT_ROWS);
    expect(invalid).toHaveLength(10);
  });

  it("strips trailing punctuation from URLs but keeps the path", () => {
    const { rows } = parseUserSerpInput("https://example.com/page.html, title here");
    expect(rows[0].url).toBe("https://example.com/page.html");
    expect(rows[0].title).toBe("title here");
  });

  it("rejects invalid URL rows and clamps positions", () => {
    const valid = validateImportRows([
      { url: "https://example.com/ok", title: "Ok", position: 3 },
      { url: "not-a-url", title: "Bad" },
      { url: "ftp://example.com/nope", title: "Wrong scheme" },
      { url: "https://example.com/huge", title: "Huge", position: 400 },
    ]);
    expect(valid).toHaveLength(2);
    expect(valid.find((row) => row.url.includes("huge"))).toMatchObject({ position: null });
  });
});

describe("SERP change detection", () => {
  const previous = [
    { rank: 1, url: "https://a.com/x", title: "A" },
    { rank: 2, url: "https://b.com/y", title: "B" },
    { rank: 3, url: "https://c.com/z", title: "C" },
  ];
  const next = [
    { rank: 1, url: "https://a.com/x", title: "A" },
    { rank: 2, url: "https://c.com/z", title: "C" },
    { rank: 3, url: "https://d.com/new", title: "D" },
  ];

  it("detects added, removed, and moved results", () => {
    const changes = computeSerpChanges(previous, next);
    expect(changes.added).toEqual([{ url: "https://d.com/new", domain: "d.com", title: "D", rank: 3 }]);
    expect(changes.removed).toEqual([{ url: "https://b.com/y", domain: "b.com", title: "B", rank: 2 }]);
    expect(changes.moved).toEqual([{ url: "https://c.com/z", domain: "c.com", title: "C", from: 3, to: 2 }]);
    expect(changes.summary).toEqual({ added: 1, removed: 1, moved: 1 });
  });

  it("reports no changes for identical snapshots", () => {
    const changes = computeSerpChanges(previous, previous);
    expect(changes.summary).toEqual({ added: 0, removed: 0, moved: 0 });
  });
});

describe("top-ranking page analysis", () => {
  it("analyzes keyword coverage in titles and URLs for top ranks only", () => {
    const rows = [
      { rank: 1, url: "https://example.com/best-running-shoes", title: "Best Running Shoes 2026" },
      { rank: 2, url: "https://other.com/random", title: "Something Else Entirely" },
      { rank: 3, url: "https://third.com/run", title: "Running" },
      { rank: 4, url: "https://ignored.com/x", title: "Ignored" },
    ];
    const pages = analyzeTopPageRows(rows, "Best Running Shoes");
    expect(pages).toHaveLength(3);
    expect(pages[0]).toMatchObject({ rank: 1, keywordInTitle: true, keywordInUrl: true, titleTokenCoverage: 1 });
    expect(pages[1]).toMatchObject({ rank: 2, keywordInTitle: false, keywordInUrl: false });
    expect(pages[2].keywordInTitle).toBe(false);
    expect(pages.find((page) => page.rank === 4)).toBeUndefined();
  });
});

describe("Search Console provider", () => {
  it("detects missing credentials honestly", () => {
    const result = gscCredentials({});
    expect(result.configured).toBe(false);
    expect(result.missing).toEqual(["GSC_CLIENT_ID", "GSC_CLIENT_SECRET", "GSC_REFRESH_TOKEN", "GSC_SITE_URL"]);
  });

  it("accepts domain and URL property formats", () => {
    expect(isValidGscSiteUrl("sc-domain:example.com")).toBe(true);
    expect(isValidGscSiteUrl("https://www.example.com/")).toBe(true);
    expect(isValidGscSiteUrl("example.com")).toBe(false);
    expect(isValidGscSiteUrl("sc-domain:")).toBe(false);
  });

  it("builds an encoded analytics URL", () => {
    expect(buildSearchAnalyticsUrl("sc-domain:example.com")).toBe(
      "https://searchconsole.googleapis.com/webmasters/v3/sites/sc-domain%3Aexample.com/searchAnalytics/query",
    );
  });

  it("parses searchAnalytics rows", () => {
    const parsed = parseSearchAnalytics({
      rows: [
        { keys: ["best shoes"], clicks: 10, impressions: 100, position: 4.2, ctr: 0.1 },
        { keys: ["more"], clicks: 0, impressions: 5 },
      ],
    });
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toEqual({ keys: ["best shoes"], impressions: 100, clicks: 10, position: 4.2, ctr: 0.1 });
    expect(parsed[1].position).toBeNull();
  });

  it("computes ISO date strings for day offsets", () => {
    const now = new Date("2026-03-15T12:00:00.000Z");
    expect(isoDaysAgo(0, { now })).toBe("2026-03-15");
    expect(isoDaysAgo(28, { now })).toBe("2026-02-15");
  });
});

describe("external SERP provider", () => {
  it("detects missing configuration", () => {
    const result = serpExternalCredentials({});
    expect(result.configured).toBe(false);
    expect(result.missing).toEqual(["SERP_EXTERNAL_ENDPOINT", "SERP_EXTERNAL_API_KEY"]);
  });

  it("requires an HTTPS endpoint", () => {
    expect(isValidSerpExternalEndpoint("https://api.example.com/serp")).toBe(true);
    expect(isValidSerpExternalEndpoint("http://api.example.com/serp")).toBe(false);
    expect(isValidSerpExternalEndpoint("not a url")).toBe(false);
  });

  it("normalizes SerpAPI-style organic results", () => {
    const rows = normalizeExternalResults({
      organic_results: [
        { position: 1, title: "First", link: "https://a.com/x", snippet: "Snip" },
        { title: "No URL" },
        { rank: 2, title: "Second", url: "https://b.com/y" },
      ],
    });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({ url: "https://a.com/x", title: "First", position: 1, snippet: "Snip" });
    expect(rows[1]).toMatchObject({ url: "https://b.com/y", position: 2, snippet: null });
  });
});

describe("SERP source labels", () => {
  it("labels every data provenance honestly", () => {
    expect(labelSerpSource("external_provider")).toContain("Live SERP data");
    expect(labelSerpSource("gsc")).toContain("Search Console");
    expect(labelSerpSource("imported")).toContain("Imported SERP data");
    expect(labelSerpSource("user_supplied")).toContain("User-supplied URLs");
    expect(labelSerpSource("unknown")).toBe("Unclassified SERP data");
  });
});
