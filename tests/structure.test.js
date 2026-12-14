import { describe, expect, it } from "vitest";
import { NAV_ITEMS } from "../lib/nav";
import { buildOverview, integrationStatus } from "../lib/overview";
import { SOURCE_LABELS } from "../lib/sources";
import { MARKETS } from "../lib/markets";
import { normalizeTerm } from "../lib/keywords";

describe("navigation", () => {
  it("covers every required module with unique hrefs and labels", () => {
    const required = [
      "/overview",
      "/explorer",
      "/research",
      "/suggestions",
      "/trends",
      "/difficulty",
      "/clustering",
      "/serp",
      "/competitors",
      "/database",
      "/projects",
      "/saved",
      "/reports",
      "/settings",
    ];
    expect(NAV_ITEMS.map((item) => item.href)).toEqual(required);
    expect(new Set(NAV_ITEMS.map((item) => item.label)).size).toBe(NAV_ITEMS.length);
    for (const item of NAV_ITEMS) {
      expect(item.label.length).toBeGreaterThan(0);
    }
  });
});

describe("overview", () => {
  it("reports integration status for database and optional providers", () => {
    const integrations = integrationStatus();
    expect(integrations.map((item) => item.id)).toContain("database");
    expect(integrations.find((item) => item.id === "google_ads").required).toBe(false);
  });

  it("defaults missing counts to zero without inventing data", () => {
    const overview = buildOverview({});
    expect(overview.researchedKeywords).toBe(0);
    expect(overview.savedKeywords).toBe(0);
    expect(overview.projects).toBe(0);
    expect(overview.notice).toMatch(/provider/i);
  });
});

describe("source labels", () => {
  it("defines all four metric classes", () => {
    expect(Object.keys(SOURCE_LABELS).sort()).toEqual(["internal", "sample", "third_party", "verified"]);
  });
});

describe("markets", () => {
  it("lists the five primary research markets", () => {
    expect(MARKETS.map((market) => market.code)).toEqual(["US", "GB", "PK", "CA", "AU"]);
  });
});

describe("normalizeTerm", () => {
  it("treats case and spacing variants as the same keyword", () => {
    expect(normalizeTerm("Best Running Shoes")).toBe("best running shoes");
    expect(normalizeTerm("  best   RUNNING   shoes ")).toBe("best running shoes");
    expect(normalizeTerm("BEST RUNNING SHOES")).toBe("best running shoes");
  });
});
