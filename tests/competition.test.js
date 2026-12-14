import { describe, expect, it } from "vitest";
import {
  calculateDifficulty,
  classifySeoDifficulty,
  summarizeSeoDifficulty,
  SEO_DIFFICULTY_WEIGHTS,
  SEO_METHODOLOGY,
} from "@/lib/intelligence/difficulty";
import {
  competitionFromMetrics,
  isSerpSnapshotFresh,
  shouldRefreshSerp,
} from "@/lib/competition";

const serpFixture = ({ exact = 0, host = "shoestore.com", homepages = 0 } = {}) =>
  Array.from({ length: 10 }, (_, index) => ({
    rank: index + 1,
    url: index < homepages ? `https://site${index}.com/` : `https://${index < 4 ? host : `site${index}.com`}/page-${index}`,
    title: index < exact ? "best running shoes - shop now" : `other article ${index}`,
    snippet: "snippet text about running",
  }));

describe("estimated SEO competition score", () => {
  it("returns insufficient data instead of inventing a score", () => {
    const result = calculateDifficulty("best running shoes", { serpResults: serpFixture().slice(0, 4) });
    expect(result.state).toBe("insufficient_data");
    expect(result.score).toBeNull();
    expect(result.missing).toContain("serp_results");
  });

  it("keeps the score bounded and labels it", () => {
    const hard = calculateDifficulty("best running shoes", { serpResults: serpFixture({ exact: 10 }) });
    const easy = calculateDifficulty("best running shoes", { serpResults: serpFixture({ host: "mixed" }) });
    for (const result of [hard, easy]) {
      expect(result.score).toBeGreaterThanOrEqual(0);
      expect(result.score).toBeLessThanOrEqual(100);
      expect(result.label).toBeTruthy();
      expect(result.methodology).toBe(SEO_METHODOLOGY);
    }
    expect(hard.score).toBeGreaterThan(easy.score);
  });

  it("re-weights and lowers confidence when backlink and authority data is missing", () => {
    const result = calculateDifficulty("best running shoes", { serpResults: serpFixture() });
    expect(result.state).toBe("limited");
    expect(result.confidence).toBe("low");
    expect(result.missing).toEqual(expect.arrayContaining(["backlinks", "authority"]));
    expect(result.factors.backlinkStrength).toBeNull();
    expect(result.factors.authority).toBeNull();
    const weightSum = Object.values(result.weightsUsed).reduce((sum, value) => sum + value, 0);
    expect(weightSum).toBeCloseTo(1, 2);
    expect(result.note.toLowerCase()).toContain("not invented");
  });

  it("uses real provider authority/backlink data when supplied", () => {
    const withData = calculateDifficulty("best running shoes", {
      serpResults: serpFixture(),
      backlinks: { referringDomains: 5000, backlinks: 20000 },
      authority: { domainAuthority: 80, pageAuthority: 70 },
    });
    expect(withData.state).toBe("full");
    expect(withData.confidence).toBe("high");
    expect(withData.factors.backlinkStrength).not.toBeNull();
    expect(withData.factors.authority).not.toBeNull();
    expect(Object.keys(withData.weightsUsed).sort()).toEqual(
      Object.keys(SEO_DIFFICULTY_WEIGHTS).sort(),
    );
  });

  it("classifies the documented 0-100 bands", () => {
    expect(classifySeoDifficulty(0).key).toBe("very_easy");
    expect(classifySeoDifficulty(20).key).toBe("very_easy");
    expect(classifySeoDifficulty(21).key).toBe("easy");
    expect(classifySeoDifficulty(40).key).toBe("easy");
    expect(classifySeoDifficulty(41).key).toBe("medium");
    expect(classifySeoDifficulty(60).key).toBe("medium");
    expect(classifySeoDifficulty(61).key).toBe("hard");
    expect(classifySeoDifficulty(80).key).toBe("hard");
    expect(classifySeoDifficulty(81).key).toBe("very_hard");
    expect(classifySeoDifficulty(100).key).toBe("very_hard");
    expect(classifySeoDifficulty(null).key).toBe("not_analyzed");
  });
});

describe("Google Ads competition stays separate from SEO", () => {
  it("extracts the real Ads level, index and bids from stored metrics", () => {
    const capturedAt = new Date("2026-12-05T10:00:00Z");
    const ads = competitionFromMetrics([
      { metricKind: "competition", value: null, textValue: "HIGH", source: "verified", capturedAt },
      { metricKind: "competition_index", value: 73, source: "verified", capturedAt },
      { metricKind: "bid_low", value: 1.2, source: "verified", capturedAt },
      { metricKind: "bid_high", value: 4.5, source: "verified", capturedAt },
      { metricKind: "search_volume", value: 2400, source: "verified", capturedAt },
      { metricKind: "difficulty_score", value: 12, source: "internal", capturedAt },
    ]);
    expect(ads).toMatchObject({
      competition: "HIGH",
      competitionIndex: 73,
      bidLow: 1.2,
      bidHigh: 4.5,
      searchVolume: 2400,
      available: true,
    });
    expect(ads.updatedAt).toEqual(capturedAt);
  });

  it("reports Ads competition unavailable without inventing a level", () => {
    const ads = competitionFromMetrics([]);
    expect(ads.available).toBe(false);
    expect(ads.competition).toBeNull();
    expect(ads.competitionIndex).toBeNull();
  });
});

describe("SERP snapshot caching", () => {
  it("treats snapshots younger than six hours as fresh", () => {
    const now = new Date("2026-12-05T12:00:00Z").getTime();
    expect(isSerpSnapshotFresh(new Date("2026-12-05T09:00:00Z"), now)).toBe(true);
    expect(isSerpSnapshotFresh(new Date("2026-12-05T05:00:00Z"), now)).toBe(false);
    expect(isSerpSnapshotFresh(null, now)).toBe(false);
  });

  it("reuses fresh snapshots unless a refresh is forced", () => {
    const now = new Date("2026-12-05T12:00:00Z").getTime();
    const latest = { capturedAt: new Date("2026-12-05T10:00:00Z") };
    expect(shouldRefreshSerp({ latest, now })).toBe(false);
    expect(shouldRefreshSerp({ latest, now, force: true })).toBe(true);
    expect(shouldRefreshSerp({ latest: null, now })).toBe(true);
  });
});

describe("SEO difficulty history", () => {
  it("reads the newest stored score without mixing in Ads competition", () => {
    const older = new Date("2026-12-04T10:00:00Z");
    const newer = new Date("2026-12-05T10:00:00Z");
    const summary = summarizeSeoDifficulty([
      { metricKind: "competition", value: null, textValue: "HIGH", source: "verified", capturedAt: newer },
      { metricKind: "difficulty_score", value: 55, source: "internal", capturedAt: older, raw: { confidence: "low", labelKey: "medium" } },
      { metricKind: "difficulty_score", value: 18, source: "internal", capturedAt: newer, raw: { confidence: "medium", labelKey: "very_easy", label: "Very Easy" } },
    ]);
    expect(summary.score).toBe(18);
    expect(summary.labelKey).toBe("very_easy");
    expect(summary.confidence).toBe("medium");
    expect(summary.capturedAt).toEqual(newer);
  });

  it("returns null when no difficulty score is stored", () => {
    expect(summarizeSeoDifficulty([])).toBeNull();
    expect(summarizeSeoDifficulty([{ metricKind: "competition", value: null, textValue: "LOW" }])).toBeNull();
  });
});
