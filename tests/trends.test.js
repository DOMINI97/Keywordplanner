import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  callTrendsService: vi.fn(),
  findKeywordRecord: vi.fn(),
  upsertKeywordRecord: vi.fn(),
  keywordTrendCreateMany: vi.fn(),
  keywordTrendFindMany: vi.fn(),
  trendRegionUpsert: vi.fn(),
  relatedQueryUpsert: vi.fn(),
  relatedTopicUpsert: vi.fn(),
  trendCollectionCreate: vi.fn(),
  trendCollectionFindMany: vi.fn(),
  trendCollectionCount: vi.fn(),
  trendRegionFindMany: vi.fn(),
  relatedQueryFindMany: vi.fn(),
  relatedTopicFindMany: vi.fn(),
  currentUser: vi.fn(),
}));

vi.mock("../lib/trendsService", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, callTrendsService: mocks.callTrendsService };
});

vi.mock("../lib/keywords", () => ({
  normalizeTerm: (value) => String(value || "").trim().toLowerCase().replace(/\s+/g, " "),
  findKeywordRecord: mocks.findKeywordRecord,
  upsertKeywordRecord: mocks.upsertKeywordRecord,
}));

vi.mock("../lib/db", () => ({
  prisma: {
    keywordTrend: { createMany: mocks.keywordTrendCreateMany, findMany: mocks.keywordTrendFindMany },
    trendRegion: { upsert: mocks.trendRegionUpsert, findMany: mocks.trendRegionFindMany },
    relatedQuery: { upsert: mocks.relatedQueryUpsert, findMany: mocks.relatedQueryFindMany },
    relatedTopic: { upsert: mocks.relatedTopicUpsert, findMany: mocks.relatedTopicFindMany },
    trendCollection: {
      create: mocks.trendCollectionCreate,
      findMany: mocks.trendCollectionFindMany,
      count: mocks.trendCollectionCount,
    },
    $transaction: vi.fn(async (operations) => Promise.all(operations)),
  },
}));

vi.mock("@/lib/apiAuth", () => ({
  currentUser: mocks.currentUser,
  unauthenticated: () => new Response(JSON.stringify({ error: "Sign in to continue." }), { status: 401 }),
}));

import {
  fetchInterest,
  fetchRegions,
  fetchRelated,
  storedTrendsForKeyword,
  trendsHistory,
  validateTrendsInput,
} from "@/lib/trendsModule";
import { callTrendsService } from "@/lib/trendsService";

const USER_ID = "user-1";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.upsertKeywordRecord.mockResolvedValue({ id: "kw-1", term: "running shoes" });
  mocks.keywordTrendCreateMany.mockResolvedValue({ count: 2 });
  mocks.trendCollectionCreate.mockResolvedValue({ id: "col-1" });
  mocks.trendRegionUpsert.mockResolvedValue({});
  mocks.relatedQueryUpsert.mockResolvedValue({});
  mocks.relatedTopicUpsert.mockResolvedValue({});
});

describe("trends validation", () => {
  it("normalizes, dedupes, and validates input", () => {
    const input = validateTrendsInput({
      keywords: ["  Running   Shoes ", "running shoes", "trail runners"],
      country: "us",
      timeframe: "today 3-m",
      language: "en",
    });
    expect(input.keywords).toEqual(["running shoes", "trail runners"]);
    expect(input.country).toBe("US");
    expect(input.timeframe).toBe("today 3-m");
  });

  it("rejects unsupported markets, ranges, languages and too many keywords", () => {
    expect(() => validateTrendsInput({ keywords: ["a b"], country: "ZZ" })).toThrow(/supported Trends market/);
    expect(() => validateTrendsInput({ keywords: ["a b"], timeframe: "yesterday" })).toThrow(/date range/);
    expect(() => validateTrendsInput({ keywords: ["a b"], language: "xx" })).toThrow(/supported language/);
    expect(() => validateTrendsInput({ keywords: ["a b", "b c", "c d", "d e", "e f", "f g"] })).toThrow(/at most 5/);
  });

  it("requires two keywords for comparison", () => {
    expect(() => validateTrendsInput({ keywords: ["a b"] }, { minKeywords: 2 })).toThrow(/at least 2/);
  });
});

describe("trends module", () => {
  it("sends the mapped language and stores interest scoped to the user", async () => {
    mocks.callTrendsService.mockResolvedValue({
      ok: true,
      provider: "pytrends",
      source: "Google Trends via PyTrends (unofficial, experimental)",
      cached: false,
      collected_at: "2026-01-01T00:00:00Z",
      notice: "relative index",
      data: { series: { "running shoes": [{ date: "2026-01-01T00:00:00Z", value: 50 }] } },
    });

    const result = await fetchInterest({
      userId: USER_ID,
      body: { keywords: ["running shoes"], country: "US", language: "en", timeframe: "today 12-m" },
    });

    expect(mocks.callTrendsService).toHaveBeenCalledWith("/interest", {
      body: { keywords: ["running shoes"], country: "US", timeframe: "today 12-m", language: "en-US" },
    });
    expect(mocks.upsertKeywordRecord).toHaveBeenCalledWith({
      term: "running shoes",
      country: "US",
      language: "en",
      userId: USER_ID,
    });
    expect(mocks.keywordTrendCreateMany).toHaveBeenCalledTimes(1);
    const call = mocks.keywordTrendCreateMany.mock.calls[0][0];
    expect(call.skipDuplicates).toBe(true);
    expect(call.data[0]).toMatchObject({ keywordId: "kw-1", source: "google_trends", value: 50 });
    expect(result.stored).toBe(2);
  });

  it("reports a storage warning but still returns fetched data", async () => {
    mocks.callTrendsService.mockResolvedValue({
      ok: true,
      provider: "pytrends",
      source: "PyTrends",
      data: { series: { "running shoes": [{ date: "2026-01-01", value: 10 }] } },
    });
    mocks.keywordTrendCreateMany.mockRejectedValue(new Error("db down"));
    const result = await fetchInterest({ userId: USER_ID, body: { keywords: ["running shoes"] } });
    expect(result.stored).toBe(0);
    expect(result.storageWarning).toMatch(/could not be saved/);
  });

  it("stores region scores with upserts and caps the rows", async () => {
    mocks.callTrendsService.mockResolvedValue({
      ok: true,
      provider: "pytrends",
      source: "PyTrends",
      data: { regions: [{ regionName: "Texas", regionCode: "US-TX", interestScore: 100 }] },
    });
    const result = await fetchRegions({ userId: USER_ID, body: { keywords: ["running shoes"], country: "US" } });
    expect(result.stored).toBe(1);
    expect(mocks.trendRegionUpsert).toHaveBeenCalledTimes(1);
    expect(mocks.trendRegionUpsert.mock.calls[0][0].where.keywordId_regionName_countryCode).toMatchObject({
      keywordId: "kw-1",
      regionName: "Texas",
      countryCode: "US",
    });
  });

  it("stores related queries with TOP/RISING types", async () => {
    mocks.callTrendsService.mockResolvedValue({
      ok: true,
      provider: "pytrends",
      source: "PyTrends",
      data: {
        related: {
          "running shoes": {
            top: [{ label: "trail shoes", type: "TOP", score: 100 }],
            rising: [{ label: "barefoot running", type: "RISING", score: 3200 }],
          },
        },
      },
    });
    const result = await fetchRelated({ userId: USER_ID, body: { keywords: ["running shoes"], country: "US" } });
    expect(result.stored).toBe(2);
    expect(mocks.relatedQueryUpsert).toHaveBeenCalledTimes(2);
  });

  it("returns stored keyword data only for the requesting user", async () => {
    mocks.findKeywordRecord.mockResolvedValue(null);
    const missing = await storedTrendsForKeyword({ userId: USER_ID, term: "running shoes", country: "US", language: "en" });
    expect(missing.found).toBe(false);
    expect(mocks.findKeywordRecord).toHaveBeenCalledWith({
      term: "running shoes",
      country: "US",
      language: "en",
      userId: USER_ID,
    });

    mocks.findKeywordRecord.mockResolvedValue({ id: "kw-1", term: "running shoes", country: "US", language: "en" });
    mocks.keywordTrendFindMany.mockResolvedValue([
      { period: new Date("2026-01-01T00:00:00Z"), value: 42 },
    ]);
    mocks.trendRegionFindMany.mockResolvedValue([]);
    mocks.relatedQueryFindMany.mockResolvedValue([]);
    mocks.relatedTopicFindMany.mockResolvedValue([]);
    const found = await storedTrendsForKeyword({ userId: USER_ID, term: "running shoes", country: "US", language: "en" });
    expect(found.found).toBe(true);
    expect(found.series[0].value).toBe(42);
    expect(mocks.keywordTrendFindMany.mock.calls[0][0].where).toMatchObject({ keywordId: "kw-1", source: "google_trends" });
  });

  it("paginates history with the user scope", async () => {
    mocks.trendCollectionFindMany.mockResolvedValue([{ id: "col-1" }]);
    mocks.trendCollectionCount.mockResolvedValue(7);
    const body = await trendsHistory({ userId: USER_ID, limit: 5, offset: 5 });
    expect(mocks.trendCollectionFindMany.mock.calls[0][0].where).toEqual({ userId: USER_ID });
    expect(body.pagination).toMatchObject({ total: 7, hasMore: true });
  });
});

describe("trends service client", () => {
  const originalUrl = process.env.TRENDS_API_URL;
  const originalKey = process.env.TRENDS_API_KEY;

  async function actualClient() {
    return vi.importActual("../lib/trendsService");
  }

  beforeEach(() => {
    process.env.TRENDS_API_URL = "http://127.0.0.1:8001";
    process.env.TRENDS_API_KEY = "secret-key";
  });

  it("reports unconfigured service without making a request", async () => {
    process.env.TRENDS_API_URL = "";
    const actual = await actualClient();
    expect(actual.trendsServiceConfig().configured).toBe(false);
    await expect(actual.callTrendsService("/interest", { body: {} })).rejects.toMatchObject({ kind: "not_configured" });
    process.env.TRENDS_API_URL = originalUrl;
  });

  it("sends the shared key and never exposes it in the error", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: false, error: "rate limited", kind: "rate_limited" }), {
      status: 429,
      headers: { "content-type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    const actual = await actualClient();
    await expect(actual.callTrendsService("/interest", { body: { keywords: ["a b"] } })).rejects.toMatchObject({
      message: "rate limited",
      kind: "rate_limited",
      status: 429,
    });
    const [url, options] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("http://127.0.0.1:8001/interest");
    expect(options.headers["x-trends-key"]).toBe("secret-key");
    vi.unstubAllGlobals();
  });

  it("maps an unreachable service to an honest error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed"); }));
    const actual = await actualClient();
    await expect(actual.callTrendsService("/interest", { body: {} })).rejects.toBeInstanceOf(actual.TrendsServiceError);
    await expect(actual.callTrendsService("/interest", { body: {} })).rejects.toMatchObject({ kind: "unreachable" });
    vi.unstubAllGlobals();
    process.env.TRENDS_API_URL = originalUrl || "";
    process.env.TRENDS_API_KEY = originalKey || "";
  });
});

describe("trends route authentication", () => {
  it("returns 401 without a session", async () => {
    mocks.currentUser.mockResolvedValue(null);
    const { POST } = await import("@/app/api/trends/interest/route");
    const response = await POST(new Request("http://localhost/api/trends/interest", { method: "POST", body: "{}" }));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Sign in to continue." });
  });
});

describe("trends route wrapper", () => {
  it("passes streaming/CSV Response objects through unchanged", async () => {
    mocks.currentUser.mockResolvedValue({ id: "csv-user" });
    const { trendsRoute } = await import("@/lib/trendsRoute");
    const route = trendsRoute(async () => new Response("term,value\r\na,1", {
      headers: { "content-type": "text/csv" },
    }));
    const response = await route(new Request("http://localhost/api/trends/export"));
    expect(response.headers.get("content-type")).toBe("text/csv");
    expect(await response.text()).toContain("term,value");
  });

  it("returns 429 once the per-user window is exhausted", async () => {
    mocks.currentUser.mockResolvedValue({ id: "rate-user" });
    const { trendsRoute } = await import("@/lib/trendsRoute");
    const route = trendsRoute(async () => ({ ok: true }));
    const statuses = [];
    for (let index = 0; index < 25; index += 1) {
      statuses.push((await route(new Request("http://localhost/api/trends/interest"))).status);
    }
    expect(statuses.slice(0, 20).every((status) => status === 200)).toBe(true);
    expect(statuses[20]).toBe(429);
  });
});
