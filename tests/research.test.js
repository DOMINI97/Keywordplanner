import { describe, expect, it, vi } from "vitest";
import { analyzeTrendSeries, analyzeMonthlyVolumeTrend } from "../lib/keyword-research/trend-analysis";
import { scoreSeoCompetition } from "../lib/keyword-research/competition-score";
import { runResearch, validateResearchInput } from "../lib/keyword-research/orchestrator";

function series(values, start = Date.UTC(2025, 0, 1)) {
  return values.map((value, index) => ({
    date: new Date(start + index * 30 * 24 * 60 * 60 * 1000).toISOString(),
    value,
  }));
}

function serpRows(count = 8) {
  return Array.from({ length: count }, (_, index) => ({
    rank: index + 1,
    url: `https://${index < 3 ? "shoestore.com" : `site${index}.com`}/running-shoes-${index}`,
    title: index < 4 ? "best running shoes guide" : `running shoes article ${index}`,
    snippet: "best running shoes reviews and buying advice",
  }));
}

function baseDeps(overrides = {}) {
  const persisted = [];
  const aiManager = vi.fn(async ({ task }) => {
    if (task === "keyword-generation") {
      return {
        ok: true,
        provider: "gemini",
        providerLabel: "Google Gemini (cloud)",
        model: "gemini-test",
        cached: false,
        fallbackUsed: false,
        attempts: [{ provider: "gemini", status: "ok" }],
        data: {
          keywords: [
            { keyword: "best running shoes", type: "comparison", intent: "commercial", rationale: "buying intent" },
            { keyword: "how to clean running shoes", type: "question", intent: "informational", rationale: "how-to" },
            { keyword: "running shoes for flat feet", type: "long_tail", intent: "commercial", rationale: "specific fit" },
          ],
          topics: [{ name: "running shoes", keywords: ["best running shoes"] }],
        },
      };
    }
    if (task === "search-intent") {
      return {
        ok: true,
        provider: "gemini",
        model: "gemini-test",
        cached: false,
        fallbackUsed: false,
        data: { results: [{ keyword: "best running shoes", intent: "commercial", confidence: "high", rationale: "buying" }] },
      };
    }
    if (task === "keyword-clustering") {
      return {
        ok: true,
        provider: "gemini",
        model: "gemini-test",
        cached: false,
        fallbackUsed: false,
        data: { clusters: [{ name: "buying guides", intent: "commercial", keywords: ["best running shoes"], rationale: "" }] },
      };
    }
    if (task === "content-analysis") {
      return {
        ok: true,
        provider: "gemini",
        model: "gemini-test",
        cached: false,
        fallbackUsed: false,
        data: { summary: "Results are buying guides.", relevance: [], contentGaps: ["shoe sizing"] },
      };
    }
    return { ok: false, error: "unexpected task" };
  });

  const deps = {
    env: {},
    aiManager,
    upsertKeywordRecord: async ({ term }) => ({ id: "seed_1", term }),
    getAiPreference: async () => ({
      mode: "auto",
      provider: null,
      fallback: true,
      ollamaModel: "llama3.2",
      geminiModel: "gemini-test",
    }),
    collectSerpEvidence: async () => ({
      state: "ok",
      rows: serpRows(),
      provider: "external_provider",
      sourceLabel: "Live SERP data (external provider)",
      capturedAt: new Date().toISOString(),
      cached: false,
      notice: null,
    }),
    collectTrendsEvidence: async () => {
      const points = series([40, 42, 45, 47, 50, 52, 55, 58, 60, 62, 64, 66]);
      return {
        state: "ok",
        interestState: "ok",
        relatedState: "ok",
        series: points,
        analysis: analyzeTrendSeries(points, { valueKind: "relative_interest" }),
        related: {
          top: [{ term: "running shoes sale", type: "TOP", score: 100 }],
          rising: [{ term: "trail running shoes", type: "RISING", score: 250 }],
        },
        provider: "pytrends",
        cached: false,
        errors: [],
        notice: "Relative interest only.",
      };
    },
    collectGoogleAdsEvidence: async () => ({ state: "not_requested", byTerm: new Map(), providerStatus: null, notice: null }),
    loadStoredSerp: async () => new Map(),
    persistMetric: async (...args) => persisted.push(args),
    createResearchRun: async () => ({ id: "run_test" }),
    readCache: async () => ({ hit: false }),
    writeCache: async () => null,
    ...overrides,
  };
  return { deps, persisted, aiManager };
}

describe("trend analysis", () => {
  it("reports rising, falling and stable directions without inventing volumes", () => {
    const rising = analyzeTrendSeries(series([20, 22, 24, 30, 34, 40]));
    const falling = analyzeTrendSeries(series([40, 38, 32, 28, 20, 18]));
    const stable = analyzeTrendSeries(series([30, 31, 29, 30, 31, 30]));
    expect(rising.direction).toBe("rising");
    expect(rising.changePct).toBeGreaterThan(0);
    expect(rising.relative).toBe(true);
    expect(falling.direction).toBe("falling");
    expect(stable.direction).toBe("stable");
  });

  it("returns insufficient_data for a short series", () => {
    const result = analyzeTrendSeries(series([50, 51]));
    expect(result.state).toBe("insufficient_data");
    expect(result.direction).toBe("insufficient_data");
    expect(result.changePct).toBeNull();
  });

  it("computes seasonality only when enough calendar months are present", () => {
    const points = Array.from({ length: 12 }, (_, index) => ({
      date: new Date(Date.UTC(2025, index, 1)).toISOString(),
      value: index === 11 ? 100 : 40,
    }));
    const result = analyzeTrendSeries(points);
    expect(result.seasonality.state).toBe("ok");
    expect(result.seasonality.peakMonth.month).toBe(12);
    expect(result.seasonality.label).toBe("high");
  });

  it("analyzes absolute Google Ads monthly history separately from relative interest", () => {
    const result = analyzeMonthlyVolumeTrend([
      { month: "JAN", year: 2025, searches: 1000 },
      { month: "FEB", year: 2025, searches: 1100 },
      { month: "MAR", year: 2025, searches: 1500 },
      { month: "APR", year: 2025, searches: 1800 },
    ]);
    expect(result.valueKind).toBe("search_volume");
    expect(result.relative).toBe(false);
    expect(result.direction).toBe("rising");
  });
});

describe("SEO competition scoring", () => {
  it("refuses to score without enough organic results", () => {
    const result = scoreSeoCompetition({ term: "best running shoes", serpResults: [] });
    expect(result.state).toBe("insufficient_data");
    expect(result.score).toBeNull();
    expect(result.family).toBe("organic_seo");
    expect(result.notGoogleAdsCompetition).toBe(true);
  });

  it("scores bounded SERP composition without inventing backlinks", () => {
    const result = scoreSeoCompetition({ term: "best running shoes", serpResults: serpRows(10) });
    expect(result.score).toBeGreaterThanOrEqual(0);
    expect(result.score).toBeLessThanOrEqual(100);
    expect(result.note).toMatch(/backlink/i);
    expect(result.isEstimate).toBe(true);
  });
});

describe("hybrid research input validation", () => {
  it("accepts explicit null AI fields from the browser payload", () => {
    const result = validateResearchInput({
      term: "espresso machine",
      country: "US",
      language: "en",
      mode: "free_ai",
      aiMode: "auto",
      aiProvider: null,
    });
    expect(result.aiMode).toBe("auto");
    expect(result.aiProvider).toBeNull();
  });

  it("still rejects an unsupported provider or mode", () => {
    expect(() => validateResearchInput({ term: "espresso machine", aiProvider: "openai" })).toThrow(/provider/i);
    expect(() => validateResearchInput({ term: "espresso machine", aiMode: "offline" })).toThrow(/mode/i);
  });
});

describe("hybrid research orchestrator", () => {
  it("runs free AI research without calling Google Ads", async () => {
    const { deps, persisted } = baseDeps();
    const result = await runResearch({
      term: "Best Running Shoes",
      country: "US",
      language: "en",
      mode: "free_ai",
      userId: "user_1",
      force: true,
      deps,
    });

    expect(result.mode).toBe("free_ai");
    expect(result.term).toBe("best running shoes");
    expect(result.keywords).toHaveLength(3);
    const seed = result.keywords[0];
    expect(seed.isSeed).toBe(true);
    expect(seed.seoDifficulty).not.toBeNull();
    expect(seed.seoDifficultyLabel).toMatch(/Easy|Medium|Hard|Very/);
    expect(seed.searchVolume).toBeNull();
    expect(seed.searchVolumeSource).toMatch(/estimate/i);
    expect(seed.volumeEstimate.state).toBe("estimated");
    expect(seed.aiProvider).toBe("gemini");
    expect(seed.dataSources).toContain("google_trends");
    expect(result.providers.googleAds.state).toBe("not_requested");
    expect(result.providers.ai.state).toBe("ai");
    expect(result.providers.ai.fallbackUsed).toBe(false);
    expect(result.relatedQueries.rising[0].term).toBe("trail running shoes");
    expect(result.runId).toBe("run_test");
    expect(result.contentAnalysis.contentGaps).toContain("shoe sizing");
    expect(persisted.some(([, kind]) => kind === "difficulty_score")).toBe(true);
    expect(persisted.some(([, kind]) => kind === "interest_index")).toBe(true);
  });

  it("adds verified Google Ads metrics in Google Data Research mode", async () => {
    const ads = {
      state: "ok",
      byTerm: new Map([
        ["best running shoes", {
          term: "best running shoes",
          searchVolume: { value: 1200, source: "verified" },
          competition: { value: "HIGH" },
          competitionIndex: { value: 82 },
          bidLow: { value: 0.45 },
          bidHigh: { value: 1.2 },
          monthlySearchVolumes: [
            { month: "JAN", year: 2025, searches: 900 },
            { month: "FEB", year: 2025, searches: 1000 },
            { month: "MAR", year: 2025, searches: 1200 },
            { month: "APR", year: 2025, searches: 1400 },
          ],
        }],
      ]),
      providerStatus: { id: "google_ads", status: "ok" },
      notice: null,
    };
    const { deps } = baseDeps({ collectGoogleAdsEvidence: async () => ads });
    const result = await runResearch({
      term: "best running shoes",
      country: "US",
      language: "en",
      mode: "google_data",
      userId: "user_1",
      force: true,
      deps,
    });
    const seed = result.keywords[0];
    expect(seed.searchVolume).toBe(1200);
    expect(seed.searchVolumeVerified).toBe(true);
    expect(seed.searchVolumeSource).toBe("Google Ads (verified)");
    expect(seed.competition).toBe("HIGH");
    expect(seed.competitionIndex).toBe(82);
    expect(seed.cpc).toBe(1.2);
    expect(seed.trendSource).toBe("google_ads");
    expect(seed.trendDirection).toBe("rising");
    expect(result.providers.googleAds.state).toBe("ok");
  });

  it("uses the internal rules engine and records it when no AI provider is available", async () => {
    const { deps, aiManager } = baseDeps();
    aiManager.mockResolvedValue({
      ok: false,
      error: "No AI provider could complete this request.",
      attempts: [{ provider: "ollama", status: "failed", error: "unreachable" }],
      fallbackUsed: false,
    });
    const result = await runResearch({
      term: "best running shoes",
      country: "US",
      language: "en",
      mode: "free_ai",
      userId: "user_1",
      force: true,
      deps,
    });
    expect(result.providers.ai.state).toBe("fallback");
    expect(result.providers.ai.provider).toBeNull();
    expect(result.providers.ai.tasks.intent.provider).toBe("internal_rules");
    expect(result.providers.ai.tasks.clustering.provider).toBe("internal_rules");
    expect(result.keywords[0].aiProvider).toBe("internal_rules");
    expect(result.keywords.length).toBeGreaterThan(1);
    expect(result.warnings.join(" ")).toMatch(/internal rules/i);
    expect(result.dataSources).toContain("keyword_generation:internal_rules");
  });

  it("keeps missing data null instead of inventing provider values", async () => {
    const { deps } = baseDeps({
      collectSerpEvidence: async () => ({
        state: "not_configured",
        rows: [],
        provider: null,
        capturedAt: null,
        cached: false,
        notice: "No external SERP provider configured.",
      }),
      collectTrendsEvidence: async () => ({
        state: "not_configured",
        interestState: "not_configured",
        relatedState: "not_configured",
        series: [],
        analysis: analyzeTrendSeries([]),
        related: { top: [], rising: [] },
        provider: null,
        cached: false,
        errors: ["not_configured"],
        notice: "Trends unavailable.",
      }),
    });
    const result = await runResearch({
      term: "best running shoes",
      country: "US",
      language: "en",
      mode: "free_ai",
      userId: "user_1",
      force: true,
      deps,
    });
    const seed = result.keywords[0];
    expect(seed.seoDifficulty).toBeNull();
    expect(seed.seoDifficultyState).toBe("insufficient_data");
    expect(seed.searchVolume).toBeNull();
    expect(seed.volumeEstimate).toBeNull();
    expect(seed.trendState).toBe("not_collected");
    expect(seed.trendDirection).toBe("insufficient_data");
    expect(result.warnings.join(" ")).toMatch(/unavailable/i);
  });
});
