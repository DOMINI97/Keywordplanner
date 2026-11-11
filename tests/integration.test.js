import { afterAll, beforeAll, describe, expect, it } from "vitest";

// API integration tests run against the dev server on localhost:3000.
// They skip automatically when the server is not running, so `npm test`
// stays useful without it. Run `npm run dev` then `npm run test:integration`
// (or just `npm test` with the server up) for full coverage.
const BASE = process.env.INTEGRATION_BASE || "http://localhost:3000";

let up = false;
const guard = (fn) => async (ctx) => {
  if (!up) ctx.skip();
  return fn(ctx);
};

async function json(path, options = {}) {
  const response = await fetch(`${BASE}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

beforeAll(async () => {
  try {
    const response = await fetch(`${BASE}/api/health`);
    up = response.ok;
    if (up) {
      await fetch(`${BASE}/api/dev/rate-limit-reset`, { method: "POST" }).catch(() => null);
    }
  } catch {
    up = false;
  }
});

describe("integration: health and overview", () => {
  it(
    "reports database connectivity honestly",
    guard(async () => {
      const { status, body } = await json("/api/health");
      expect(status).toBe(200);
      expect(body.database).toBe("connected");
    }),
  );

  it(
    "returns overview aggregates without fabricating data",
    guard(async () => {
      const { status, body } = await json("/api/overview");
      expect(status).toBe(200);
      expect(body).toHaveProperty("researchedKeywords");
      expect(body).toHaveProperty("projects");
    }),
  );
});

describe("integration: input validation", () => {
  it(
    "rejects invalid markets and keywords with 400",
    guard(async () => {
      const badMarket = await json("/api/database?country=XX");
      expect(badMarket.status).toBe(400);
      const empty = await json("/api/intelligence", { method: "POST", body: JSON.stringify({ terms: [] }) });
      expect(empty.status).toBe(400);
    }),
  );

  it(
    "rejects oversized metrics batches",
    guard(async () => {
      const terms = Array.from({ length: 51 }, (_, index) => `term ${index}`);
      const { status } = await json("/api/metrics", { method: "POST", body: JSON.stringify({ terms, country: "US", language: "en" }) });
      expect(status).toBe(400);
    }),
  );
});

describe("integration: provider honesty", () => {
  it(
    "status endpoints list env var names but never values",
    guard(async () => {
      const serp = await json("/api/serp/status");
      expect(serp.status).toBe(200);
      const serialized = JSON.stringify(serp.body);
      expect(serialized).not.toMatch(/Bearer |api_key=|token: "/);
      for (const missing of [...serp.body.externalProvider.missing, ...serp.body.googleSearchConsole.missing]) {
        expect(missing).toMatch(/^[A-Z][A-Z0-9_]+$/);
      }
    }),
  );

  it(
    "lookup without providers is an honest no-op, not fake data",
    guard(async () => {
      const { status, body } = await json("/api/serp", { method: "POST", body: JSON.stringify({ term: "integration probe term", country: "US" }) });
      expect(status).toBe(200);
      expect(body.configured).toBe(false);
      expect(body.results).toHaveLength(0);
    }),
  );
});

describe("integration: keyword database", () => {
  it(
    "paginates and includes provenance fields",
    guard(async () => {
      const { status, body } = await json("/api/database?limit=5");
      expect(status).toBe(200);
      expect(body.keywords.length).toBeLessThanOrEqual(5);
      for (const keyword of body.keywords) {
        expect(keyword.freshness).toBeDefined();
        expect(keyword.searchVolume === null || typeof keyword.searchVolume === "number").toBe(true);
      }
    }),
  );

  it(
    "detail lookup fails with a friendly message for unknown terms",
    guard(async () => {
      const { status, body } = await json("/api/database/keyword?term=zzz integration missing&country=US");
      expect(status).toBe(400);
      expect(body.error).toBe("Keyword not found in the database.");
    }),
  );
});

describe("integration: rate limiting", () => {
  afterAll(async () => {
    if (up) await fetch(`${BASE}/api/dev/rate-limit-reset`, { method: "POST" }).catch(() => null);
  });

  it(
    "returns 429 when an expensive endpoint is hammered",
    guard(async () => {
      let sawRateLimit = false;
      for (let index = 0; index < 70 && !sawRateLimit; index += 1) {
        const response = await fetch(`${BASE}/api/database?limit=1&offset=0`);
        if (response.status === 429) sawRateLimit = true;
      }
      expect(sawRateLimit).toBe(true);
    }),
  );
});
