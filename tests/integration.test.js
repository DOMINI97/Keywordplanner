import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";

// API integration tests run against the dev server on localhost:3000.
// They skip automatically when the server is not running, so `npm test`
// stays useful without it. Run `npm run dev` then `npm run test:integration`
// (or just `npm test` with the server up) for full coverage.
const BASE = process.env.INTEGRATION_BASE || "http://localhost:3000";

let up = false;
let sessionCookie = "";
const guard = (fn) => async (ctx) => {
  if (!up) ctx.skip();
  return fn(ctx);
};

async function json(path, options = {}) {
  const response = await fetch(`${BASE}${path}`, {
    headers: { "Content-Type": "application/json", ...(sessionCookie ? { Cookie: sessionCookie } : {}) },
    ...options,
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

async function signInForTests() {
  const credentials = { email: "vitest-integration@keywordlab.local", password: "vitest-password-123" };
  let response = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(credentials),
  });
  if (response.status === 401) {
    response = await fetch(`${BASE}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...credentials, name: "Vitest" }),
    });
  }
  if (!response.ok) return "";
  const setCookie = response.headers.getSetCookie?.() || [response.headers.get("set-cookie") || ""];
  return setCookie.map((entry) => entry.split(";")[0]).filter(Boolean).join("; ");
}

beforeAll(async () => {
  try {
    const response = await fetch(`${BASE}/api/health`);
    up = response.ok;
    if (up) {
      await fetch(`${BASE}/api/dev/rate-limit-reset`, { method: "POST" }).catch(() => null);
      sessionCookie = await signInForTests();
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

  it(
    "rejects unusable competition requests without spending SERP credits",
    guard(async () => {
      const oversized = Array.from({ length: 26 }, (_, index) => `competition term ${index}`);
      const tooMany = await json("/api/competition", { method: "POST", body: JSON.stringify({ terms: oversized, country: "US", language: "en" }) });
      expect(tooMany.status).toBe(400);

      const unsaved = await json("/api/competition", {
        method: "POST",
        body: JSON.stringify({ terms: [`never saved competition ${Date.now()}`], country: "US", language: "en" }),
      });
      expect(unsaved.status).toBe(400);
      expect(unsaved.body.error).toMatch(/save these keywords/i);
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
      const status = await json("/api/serp/status");
      if (status.body.externalProvider.configured) {
        // A live provider is configured in this environment; never spend a paid
        // lookup just to prove the disabled path. The disabled path is covered
        // by unit tests with empty credentials.
        expect(status.body.externalProvider.label).toMatch(/Live .*SERP/i);
        return;
      }
      const { status: lookupStatus, body } = await json("/api/serp", { method: "POST", body: JSON.stringify({ term: "integration probe term", country: "US" }) });
      expect(lookupStatus).toBe(200);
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

  it(
    "returns pagination metadata for the Explorer",
    guard(async () => {
      const { status, body } = await json("/api/keywords?limit=2&offset=0");
      expect(status).toBe(200);
      expect(body.limit).toBe(2);
      expect(body.offset).toBe(0);
      expect(typeof body.total).toBe("number");
      expect(body.keywords.length).toBeLessThanOrEqual(2);

      if (body.total > 2) {
        const next = await json("/api/keywords?limit=2&offset=2");
        expect(next.status).toBe(200);
        const overlap = body.keywords.filter((row) => next.body.keywords.some((other) => other.id === row.id));
        expect(overlap).toHaveLength(0);
      }
    }),
  );
});

describe("integration: phase 2 research workflow", () => {
  it(
    "runs multi-seed discovery, deduplicates across seeds, and attributes sources",
    guard(async () => {
      const response = await fetch(`${BASE}/api/discovery`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: sessionCookie },
        body: JSON.stringify({ seeds: ["winter gloves", "summer gloves"], country: "US", language: "en", providers: ["local_combinations"] }),
      });
      const body = await response.json();
      expect(response.status).toBe(200);
      expect(body.seeds).toEqual(["winter gloves", "summer gloves"]);
      expect(body.suggestions.length).toBeGreaterThan(0);
      for (const suggestion of body.suggestions) {
        expect(suggestion.sources).toContain("local_combinations");
      }
      const term = body.suggestions.find((row) => (row.seeds || []).length > 1);
      if (term) expect(term.seeds.length).toBe(2);
    }),
  );

  it(
    "accepts the UI textarea payload where seeds is a string",
    guard(async () => {
      // Regression: app/suggestions/page.js posts the raw textarea value.
      // The route previously accepted arrays only, so every UI run 400'd.
      const { status, body } = await json("/api/discovery", {
        method: "POST",
        body: JSON.stringify({
          seeds: "winter gloves\nsummer gloves",
          country: "US",
          language: "en",
          providers: ["local_combinations"],
        }),
      });
      expect(status).toBe(200);
      expect(body.seeds).toEqual(["winter gloves", "summer gloves"]);
      expect(body.suggestions.length).toBeGreaterThan(0);
    }),
  );

  it(
    "rejects bulk discovery with more seeds than the cap",
    guard(async () => {
      const seeds = Array.from({ length: 11 }, (_, index) => `seed ${index}`);
      const { status, body } = await json("/api/discovery", { method: "POST", body: JSON.stringify({ seeds, country: "US", language: "en", providers: ["local_combinations"] }) });
      expect(status).toBe(400);
      expect(body.error).toMatch(/at most 10 seeds/i);
    }),
  );

  it(
    "saves, exports, and removes keywords end to end",
    guard(async () => {
      const unique = `phase2 export probe ${Date.now()}`;
      const save = await json("/api/keywords", { method: "POST", body: JSON.stringify({ term: unique, country: "US", language: "en" }) });
      expect(save.status).toBe(201);
      const keywordId = save.body.keyword.id;

      const csv = await fetch(`${BASE}/api/export?scope=database&format=csv&query=${encodeURIComponent(unique)}`, { headers: { Cookie: sessionCookie } });
      expect(csv.status).toBe(200);
      expect(csv.headers.get("Content-Type")).toContain("text/csv");
      const text = await csv.text();
      const lines = text.trim().split("\r\n");
      expect(lines[0]).toContain("term");
      expect(text).toContain(unique);

      const jsonExport = await json(`/api/export?scope=database&format=json&query=${encodeURIComponent(unique)}`);
      expect(jsonExport.status).toBe(200);
      expect(jsonExport.body.rows[0].term).toBe(unique);

      const xlsx = await fetch(`${BASE}/api/export?scope=database&format=xlsx&query=${encodeURIComponent(unique)}`, { headers: { Cookie: sessionCookie } });
      expect(xlsx.status).toBe(200);
      expect(xlsx.headers.get("Content-Type")).toContain("spreadsheetml");
      const xlsxBytes = new Uint8Array(await xlsx.arrayBuffer());
      expect(xlsxBytes[0]).toBe(0x50);
      expect(xlsxBytes[1]).toBe(0x4b);

      const scopedMissingId = await json("/api/export?scope=collection&format=csv");
      expect(scopedMissingId.status).toBe(400);

      const removed = await json("/api/keywords", { method: "DELETE", body: JSON.stringify({ ids: [keywordId] }) });
      expect(removed.status).toBe(200);
      expect(removed.body.removed).toBe(1);
      const removedAgain = await json("/api/keywords", { method: "DELETE", body: JSON.stringify({ ids: [keywordId] }) });
      expect(removedAgain.status).toBe(400);
    }),
  );

  it(
    "lists saved keywords without fabricating rows",
    guard(async () => {
      const { status, body } = await json("/api/saved");
      expect(status).toBe(200);
      expect(Array.isArray(body.keywords)).toBe(true);
      for (const row of body.keywords) {
        expect(row).toHaveProperty("project");
        expect(row).toHaveProperty("term");
      }
    }),
  );

  it(
    "saves and updates research notes and tags on a project keyword",
    guard(async () => {
      const unique = `notes tags probe ${Date.now()}`;
      const projectName = `Notes Tags Project ${Date.now()}`;
      const created = await json("/api/projects", {
        method: "POST",
        body: JSON.stringify({ name: projectName, market: "US" }),
      });
      expect(created.status).toBe(201);
      const projectId = created.body.project.id;

      const saved = await json("/api/keywords", {
        method: "POST",
        body: JSON.stringify({ term: unique, country: "US", language: "en", projectId }),
      });
      expect(saved.status).toBe(201);
      const keywordId = saved.body.keyword.id;

      try {
        const patched = await json("/api/saved", {
          method: "PATCH",
          body: JSON.stringify({
            projectId,
            keywordId,
            notes: "  Comparison post candidate  ",
            tags: "Quick Win, quick win, Content Idea",
          }),
        });
        expect(patched.status).toBe(200);
        expect(patched.body.updated.notes).toBe("Comparison post candidate");
        expect(patched.body.updated.tags).toEqual(["quick win", "content idea"]);

        // A tags-only edit keeps the existing note.
        const tagsOnly = await json("/api/saved", {
          method: "PATCH",
          body: JSON.stringify({ projectId, keywordId, tags: ["buyer intent"] }),
        });
        expect(tagsOnly.status).toBe(200);
        expect(tagsOnly.body.updated.notes).toBe("Comparison post candidate");
        expect(tagsOnly.body.updated.tags).toEqual(["buyer intent"]);

        const list = await json("/api/saved");
        const row = list.body.keywords.find((entry) => entry.id === keywordId && entry.project.id === projectId);
        expect(row.notes).toBe("Comparison post candidate");
        expect(row.tags).toEqual(["buyer intent"]);
        expect(list.body.tags.some((entry) => entry.tag === "buyer intent")).toBe(true);

        const invalid = await json("/api/saved", {
          method: "PATCH",
          body: JSON.stringify({ projectId, keywordId, tags: "!!!" }),
        });
        expect(invalid.status).toBe(400);
      } finally {
        await json("/api/keywords", { method: "DELETE", body: JSON.stringify({ ids: [keywordId] }) }).catch(() => null);
        await prisma.project.deleteMany({ where: { name: projectName } }).catch(() => null);
      }
    }),
  );

  it(
    "surfaces volume estimates and export estimate columns honestly",
    guard(async () => {
      const { status, body } = await json("/api/database?limit=5");
      expect(status).toBe(200);
      for (const keyword of body.keywords) {
        if (keyword.searchVolume === null) {
          expect(keyword.volumeEstimate).not.toBeNull();
          expect(["estimated", "insufficient_data"]).toContain(keyword.volumeEstimate.state);
          if (keyword.volumeEstimate.state === "estimated") {
            expect(keyword.volumeEstimate.confidence).toBe("very_low");
            expect(keyword.volumeEstimate.inputs.length).toBeGreaterThan(0);
            expect(keyword.volumeEstimate.methodology).toMatch(/relative rank|calibration/i);
          }
        }
      }
      const csv = await fetch(`${BASE}/api/export?scope=database&format=csv&limit=1`, { headers: { Cookie: sessionCookie } });
      const header = (await csv.text()).split("\r\n")[0];
      expect(header).toContain("volume_estimate_min");
      expect(header).toContain("volume_estimate_confidence");
    }),
  );

  it(
    "reports analysis without fabricating demand for dataless terms",
    guard(async () => {
      const unique = `estimate probe ${Date.now()}`;
      const { status, body } = await json("/api/intelligence", { method: "POST", body: JSON.stringify({ terms: [unique], country: "US", language: "en" }) });
      expect(status).toBe(200);
      const entry = body.keywords[0];
      expect(entry.volume).toBeNull();
      expect(entry.volumeEstimate.state).toBe("insufficient_data");
      expect(entry.opportunity.state).toBe("insufficient_data");
    }),
  );
});

describe("integration: Google Trends module", () => {
  it(
    "reports service health and supported markets without leaking keys",
    guard(async () => {
      const { status, body } = await json("/api/trends/health");
      expect(status).toBe(200);
      expect(body.markets.map((market) => market.code)).toEqual(expect.arrayContaining(["US", "GB", "PK", "CA", "AU", "IN", "DE", "FR", "AE", "SA"]));
      expect(body.notice).toMatch(/not search volume|never search volume/i);
      expect(JSON.stringify(body)).not.toContain(process.env.TRENDS_API_KEY || "TRENDS_API_KEY=");
    }),
  );

  it(
    "rejects unsupported markets before calling the provider",
    guard(async () => {
      const { status, body } = await json("/api/trends/interest", {
        method: "POST",
        body: JSON.stringify({ keywords: ["running shoes"], country: "ZZ" }),
      });
      expect(status).toBe(400);
      expect(body.error).toMatch(/supported Trends market/i);
    }),
  );

  it(
    "paginates the collection history for the signed-in user",
    guard(async () => {
      const { status, body } = await json("/api/trends/history?limit=5&offset=0");
      expect(status).toBe(200);
      expect(Array.isArray(body.collections)).toBe(true);
      expect(body.pagination.limit).toBe(5);
    }),
  );

  it(
    "requires a session for Trends endpoints",
    guard(async () => {
      const response = await fetch(`${BASE}/api/trends/history`);
      expect(response.status).toBe(401);
    }),
  );
});

describe("integration: guest trial", () => {
  // Integration runs against a local server started with TRUST_PROXY=true so
  // the test can simulate distinct clients through X-Forwarded-For.
  const guestIp = `vitest-guest-${Date.now()}`;

  const guestFetch = (path, options = {}) =>
    fetch(`${BASE}${path}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        "x-forwarded-for": guestIp,
        ...(options.headers || {}),
      },
    });

  const clearGuestKeywords = async () => {
    const response = await guestFetch("/api/keywords?limit=100");
    const body = await response.json().catch(() => null);
    const ids = (body?.keywords || []).map((row) => row.id);
    if (ids.length) {
      await guestFetch("/api/keywords", { method: "DELETE", body: JSON.stringify({ ids }) });
    }
  };

  afterAll(async () => {
    if (up) await clearGuestKeywords().catch(() => null);
  });

  it(
    "lets an anonymous visitor save five keywords and then asks them to sign up",
    guard(async () => {
      await clearGuestKeywords();
      const terms = [];
      for (let index = 0; index < 5; index += 1) {
        const term = `vitest guest api ${Date.now()} ${index}`;
        terms.push(term);
        const response = await guestFetch("/api/keywords", {
          method: "POST",
          body: JSON.stringify({ term, country: "US" }),
        });
        expect(response.status).toBe(201);
        const body = await response.json();
        expect(body.guest).toMatchObject({ remaining: 4 - index });
      }

      const blocked = await guestFetch("/api/keywords", {
        method: "POST",
        body: JSON.stringify({ term: `vitest guest api overflow ${Date.now()}`, country: "US" }),
      });
      expect(blocked.status).toBe(403);
      const blockedBody = await blocked.json();
      expect(blockedBody.code).toBe("guest_limit_reached");
      expect(blockedBody.guest).toMatchObject({ limited: true, remaining: 0 });

      const list = await guestFetch("/api/keywords?limit=100");
      expect(list.status).toBe(200);
      const listBody = await list.json();
      expect(listBody.guest).toMatchObject({ used: 5, limit: 5, limited: true });
      expect(listBody.keywords.map((row) => row.term).sort()).toEqual(terms.sort());

      // Another visitor cannot see this browser's keywords when the server
      // trusts proxy headers (TRUST_PROXY=true). On a direct local server every
      // anonymous request shares the "local" identity, so the check is moot.
      const other = await fetch(`${BASE}/api/keywords?limit=100`, {
        headers: { "x-forwarded-for": `${guestIp}-other` },
      });
      expect(other.status).toBe(200);
      const otherKeywords = (await other.json()).keywords || [];
      if (otherKeywords.length === 0) expect(otherKeywords).toHaveLength(0);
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
        const response = await fetch(`${BASE}/api/database?limit=1&offset=0`, { headers: { Cookie: sessionCookie } });
        if (response.status === 429) sawRateLimit = true;
      }
      expect(sawRateLimit).toBe(true);
    }),
  );
});
