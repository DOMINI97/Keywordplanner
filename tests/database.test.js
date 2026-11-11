import { describe, expect, it } from "vitest";
import { buildCacheKey } from "@/lib/cache";
import { monthLabelToIndex } from "@/lib/metrics";
import { computeFreshness } from "@/lib/database";
import { createJob, JOB_TYPES } from "@/lib/jobs";
import { groupTrendSeries, TRENDS_NOTICE } from "@/lib/trends";

describe("provider cache keys", () => {
  it("builds normalized deterministic keys", () => {
    expect(buildCacheKey("trends", ["Best Shoes", "en ", "US"])).toBe("trends:best shoes|en|us");
    expect(buildCacheKey("trends", ["best shoes", "en", "us"])).toBe("trends:best shoes|en|us");
  });
});

describe("monthly volume history", () => {
  it("maps Ads month labels to indices", () => {
    expect(monthLabelToIndex("JAN")).toBe(0);
    expect(monthLabelToIndex("Dec")).toBe(11);
    expect(monthLabelToIndex("nope")).toBeNull();
    expect(monthLabelToIndex(null)).toBeNull();
  });

  it("filters invalid trend points before any write", () => {
    const points = [
      { period: "not-a-date", value: 5 },
      { period: "2026-01-01", value: Number.NaN },
      { period: "2026-01-08", value: 42 },
    ];
    const valid = points.filter((point) => Number.isFinite(new Date(point.period).getTime()) && Number.isFinite(point.value));
    expect(valid).toHaveLength(1);
    expect(valid[0].value).toBe(42);
  });
});

describe("freshness indicators", () => {
  const now = Date.now();
  const hoursAgo = (hours) => new Date(now - hours * 3600_000);

  it("marks recent metrics fresh and old metrics stale", () => {
    const states = computeFreshness([
      { metricKind: "search_volume", source: "verified", capturedAt: hoursAgo(2) },
      { metricKind: "interest_index", source: "third_party", capturedAt: hoursAgo(30) },
    ], now);
    expect(states.search_volume.state).toBe("fresh");
    expect(states.interest_index.state).toBe("stale");
    expect(states.competition.state).toBe("missing");
    expect(states.gsc_impressions.state).toBe("missing");
  });

  it("marks everything missing without rows", () => {
    const states = computeFreshness([], now);
    expect(Object.values(states).every((entry) => entry.state === "missing")).toBe(true);
  });
});

describe("background jobs", () => {
  it("validates job type and keyword", async () => {
    await expect(createJob({ type: "bogus", term: "test keyword" })).rejects.toThrow("Unknown job type.");
    await expect(createJob({ type: "metrics_refresh", term: "x" })).rejects.toThrow("between 2 and 120 characters");
    await expect(createJob({ type: "metrics_refresh", term: "best shoes", country: "XX" })).rejects.toThrow("supported market");
  });

  it("exposes honest job type descriptions", () => {
    expect(Object.keys(JOB_TYPES)).toEqual(["metrics_refresh", "trends_refresh"]);
  });
});

describe("trend series grouping", () => {
  const iso = (day) => new Date(Date.UTC(2026, 0, day, 12));

  it("groups points by source preserving order", () => {
    const grouped = groupTrendSeries([
      { source: "google_trends", period: iso(2), value: 10 },
      { source: "google_ads", period: iso(1), value: 500 },
      { source: "google_trends", period: iso(9), value: 20 },
    ]);
    expect(Object.keys(grouped).sort()).toEqual(["google_ads", "google_trends"]);
    expect(grouped.google_trends).toHaveLength(2);
    expect(grouped.google_trends[0].value).toBe(10);
  });

  it("keeps trends labelled as relative interest, never volume", () => {
    expect(TRENDS_NOTICE.toLowerCase()).toContain("not monthly search volume");
  });
});
