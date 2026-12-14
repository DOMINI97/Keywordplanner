import { describe, expect, it, vi } from "vitest";
import {
  GEO_TARGETS,
  GOOGLE_ADS_API_VERSION,
  LANGUAGE_CONSTANTS,
  adsCredentials,
  describeGoogleAdsError,
  fetchHistoricalMetrics,
  normalizeCustomerId,
  parseHistoricalMetrics,
} from "../lib/providers/googleAds";
import { MARKETS } from "../lib/markets";
import { LANGUAGES } from "../lib/languages";
import { resetProviderBudgets } from "../lib/providerBudget";
import { METRICS_NOTICE, METRICS_TTL_MS, metricIsFresh, summarizeTermMetrics, validateMetricsRequest } from "../lib/metrics";

describe("google ads constant mappings", () => {
  it("maps every supported market to a geo target constant", () => {
    for (const market of MARKETS) {
      expect(GEO_TARGETS[market.code]).toBeTypeOf("number");
    }
    expect(GEO_TARGETS.US).toBe(2840);
    expect(GEO_TARGETS.PK).toBe(2586);
  });

  it("maps every supported language to a language constant", () => {
    for (const language of LANGUAGES) {
      expect(LANGUAGE_CONSTANTS[language.code]).toBeTypeOf("number");
    }
    expect(LANGUAGE_CONSTANTS.en).toBe(1000);
    expect(LANGUAGE_CONSTANTS.ur).toBe(1041);
  });
});

describe("adsCredentials", () => {
  it("requires the four credentials and reports missing env vars", () => {
    const result = adsCredentials({
      GOOGLE_ADS_CUSTOMER_ID: "123-456-7890",
    });
    expect(result.configured).toBe(false);
    expect(result.missing).toHaveLength(3);
  });

  it("accepts a complete set including optional login customer id", () => {
    const result = adsCredentials({
      GOOGLE_ADS_CUSTOMER_ID: "1234567890",
      GOOGLE_ADS_CLIENT_ID: "id",
      GOOGLE_ADS_CLIENT_SECRET: "secret",
      GOOGLE_ADS_REFRESH_TOKEN: "refresh",
      GOOGLE_ADS_LOGIN_CUSTOMER_ID: "999-888-7777",
    });
    expect(result.configured).toBe(true);
    expect(result.credentials.loginCustomerId).toBe("999-888-7777");
    expect(result.missing).toEqual([]);
  });
});

describe("normalizeCustomerId", () => {
  it("strips formatting from customer ids", () => {
    expect(normalizeCustomerId("123-456-7890")).toBe("1234567890");
    expect(normalizeCustomerId(" 987 654 3210 ")).toBe("9876543210");
  });
});

describe("parseHistoricalMetrics", () => {
  it("converts an API response into per-term metric records with micros converted", () => {
    const parsed = parseHistoricalMetrics({
      results: [
        {
          text: "best running shoes",
          keywordMetrics: {
            avgMonthlySearches: "45000",
            competition: "MEDIUM",
            competitionIndex: 52,
            lowTopOfPageBidMicros: "500000",
            highTopOfPageBidMicros: "1750000",
            monthlySearchVolumes: [
              { month: "MARCH", year: 2026, monthlySearches: 42000 },
              { month: "APRIL", year: 2026, monthlySearches: 48000 },
            ],
          },
        },
        { keywordMetrics: null },
      ],
    });
    expect(parsed).toHaveLength(1);
    const entry = parsed[0];
    expect(entry.term).toBe("best running shoes");
    expect(entry.avgMonthlySearches).toBe(45000);
    expect(entry.competition).toBe("MEDIUM");
    expect(entry.competitionIndex).toBe(52);
    expect(entry.bidLow).toBe(0.5);
    expect(entry.bidHigh).toBe(1.75);
    expect(entry.monthlySearchVolumes).toHaveLength(2);
  });
});

describe("metricIsFresh", () => {
  it("applies per-provider TTLs", () => {
    const now = Date.now();
    const metric = { capturedAt: new Date(now - 2 * 24 * 60 * 60 * 1000) };
    expect(metricIsFresh(metric, now, METRICS_TTL_MS.google_ads)).toBe(true);
    expect(metricIsFresh(metric, now, METRICS_TTL_MS.google_trends)).toBe(false);
    expect(metricIsFresh(null, now)).toBe(false);
  });
});

describe("summarizeTermMetrics", () => {
  it("prefers verified metrics over third-party ones and exposes raw monthly volumes", () => {
    const summary = summarizeTermMetrics([
      { metricKind: "search_volume", source: "third_party", value: 10, capturedAt: "2026-11-01" },
      { metricKind: "search_volume", source: "verified", value: 45000, capturedAt: "2026-11-09", raw: { monthlySearchVolumes: [{ month: "MARCH", searches: 42000 }] } },
      { metricKind: "competition", source: "verified", textValue: "MEDIUM", capturedAt: "2026-11-09" },
      { metricKind: "bid_low", source: "verified", value: 0.5, capturedAt: "2026-11-09" },
      { metricKind: "bid_high", source: "verified", value: 1.75, capturedAt: "2026-11-09" },
      { metricKind: "interest_index", source: "third_party", value: 61, capturedAt: "2026-11-10" },
      { metricKind: "keyword_difficulty", source: "third_party", value: 47, capturedAt: "2026-11-10" },
    ]);
    expect(summary.searchVolume.value).toBe(45000);
    expect(summary.searchVolume.source).toBe("verified");
    expect(summary.monthlySearchVolumes).toEqual([{ month: "MARCH", searches: 42000 }]);
    expect(summary.competition.value).toBe("MEDIUM");
    expect(summary.interestIndex.value).toBe(61);
    expect(summary.keywordDifficulty.value).toBe(47);
  });

  it("leaves fields empty when nothing was captured", () => {
    const summary = summarizeTermMetrics([]);
    expect(summary.searchVolume).toBeNull();
    expect(summary.monthlySearchVolumes).toBeNull();
  });
});

describe("validateMetricsRequest", () => {
  it("rejects invalid input and normalizes terms", () => {
    expect(validateMetricsRequest({ terms: [], country: "PK", language: "en" }).error).toMatch(/at least one/i);
    expect(validateMetricsRequest({ terms: ["x"], country: "XX", language: "en" }).error).toMatch(/market/i);
    expect(validateMetricsRequest({ terms: ["x"], country: "PK", language: "zz" }).error).toMatch(/language/i);
    const ok = validateMetricsRequest({ terms: ["  BEST   Shoes  ", "x".repeat(130)], country: "PK", language: "en" });
    expect(ok.terms).toEqual(["best shoes"]);
  });
});

describe("metrics honesty notice", () => {
  it("describes the labelled estimate instead of denying that estimates exist", () => {
    expect(METRICS_NOTICE).not.toMatch(/never generates search-volume estimates/i);
    expect(METRICS_NOTICE).toMatch(/very-low-confidence estimate/i);
    expect(METRICS_NOTICE).toMatch(/never presented as verified search volume/i);
  });
});

describe("google ads API version", () => {
  it("turns common Google Ads permission errors into actionable messages", () => {
    const failure = (code) => ({
      error: { details: [{ errors: [{ errorCode: { authorizationError: code } }] }] },
    });
    expect(describeGoogleAdsError(403, failure("DEVELOPER_TOKEN_NOT_APPROVED"))).toMatch(/Basic or Standard access/);
    expect(describeGoogleAdsError(403, failure("USER_PERMISSION_DENIED"))).toMatch(/LOGIN_CUSTOMER_ID/);
    expect(describeGoogleAdsError(403, {})).toBe("auth_failed");
  });

  it("calls a supported API version with the v26 keyword payload", async () => {
    const originalFetch = global.fetch;
    const calls = [];
    global.fetch = vi.fn(async (url, init) => {
      const href = String(url);
      calls.push({ url: href, init });
      if (href.includes("oauth2.googleapis.com/token")) {
        return new Response(JSON.stringify({ access_token: "test-token" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({
        results: [{
          text: "cars",
          keywordMetrics: {
            avgMonthlySearches: "1000",
            competition: "MEDIUM",
            competitionIndex: "50",
            lowTopOfPageBidMicros: "1000000",
            highTopOfPageBidMicros: "2000000",
            monthlySearchVolumes: [],
          },
        }],
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    });
    try {
      resetProviderBudgets();
      const result = await fetchHistoricalMetrics({
        terms: ["car", "cars"],
        country: "US",
        language: "en",
        env: {
          GOOGLE_ADS_CUSTOMER_ID: "123-456-7890",
          GOOGLE_ADS_CLIENT_ID: "client-id",
          GOOGLE_ADS_CLIENT_SECRET: "client-secret",
          GOOGLE_ADS_REFRESH_TOKEN: "refresh-token",
        },
      });
      expect(result.ok).toBe(true);
      expect(GOOGLE_ADS_API_VERSION).toBe("v26");
      const adsCall = calls.find((call) => call.url.includes("googleads.googleapis.com"));
      expect(adsCall.url).toContain(`/v26/customers/1234567890:generateKeywordHistoricalMetrics`);
      const payload = JSON.parse(adsCall.init.body);
      expect(payload.keywords).toEqual(["car", "cars"]);
      expect(payload.keywordPlanNetwork).toBe("GOOGLE_SEARCH");
      expect(payload.keywordSeed).toBeUndefined();
      expect(payload.pageSize).toBeUndefined();
    } finally {
      global.fetch = originalFetch;
      resetProviderBudgets();
    }
  });
});
