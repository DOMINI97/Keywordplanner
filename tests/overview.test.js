import { describe, expect, it } from "vitest";
import { buildOverview } from "../lib/overview";
import { assertNotPresentedAsGoogleVolume, labelSource } from "../lib/sources";
import { isKnownMarket } from "../lib/markets";

describe("overview", () => {
  it("does not invent opportunities or trend points", () => {
    const overview = buildOverview({ keywords: 2, saved: 1, projects: 1 });
    expect(overview.researchedKeywords).toBe(2);
    expect(overview.opportunities).toEqual([]);
    expect(overview.trendSeries).toEqual([]);
  });
});

describe("sources", () => {
  it("labels sample data separately from verified metrics", () => {
    expect(labelSource("sample")).toMatch(/sample/i);
    expect(labelSource("verified")).toMatch(/Verified/);
  });

  it("rejects unverified credentials claiming Google volume", () => {
    expect(() => assertNotPresentedAsGoogleVolume({
      metricKind: "search_volume",
      source: "verified",
      provider: "google_ads",
      credentialed: false,
    })).toThrow(/credentials/);
  });
});

describe("markets", () => {
  it("includes the primary research markets", () => {
    for (const code of ["US", "GB", "PK", "CA", "AU"]) {
      expect(isKnownMarket(code)).toBe(true);
    }
  });
});
