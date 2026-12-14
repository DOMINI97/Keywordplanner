import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { countKeywords, createKeywordRecord, listKeywords } from "@/lib/keywords";
import { GUEST_KEYWORD_LIMIT, claimGuestKeywords, guestUsage } from "@/lib/guest";
import { updateProjectKeywordMeta } from "@/lib/projects";
import { analyzeKeywords } from "@/lib/intelligence";
import { addKeywordsToCollection, createCollection, deleteCollection } from "@/lib/database";
import { listKeywordDatabase } from "@/lib/database";

// Database roundtrip tests run against the local PostgreSQL instance
// (port 5433). They are skipped automatically when the database is down.
let dbUp = false;
const guard = (fn) => async (ctx) => {
  if (!dbUp) ctx.skip();
  return fn(ctx);
};

const cleanup = async (term) => {
  await prisma.keyword.deleteMany({ where: { term, country: "US", language: "en" } });
};

beforeAll(async () => {
  try {
    await prisma.keyword.count();
    dbUp = true;
  } catch {
    dbUp = false;
  }
});

afterAll(async () => {
  await cleanup("wk8 dedupe test").catch(() => null);
  await cleanup("wk8 cascade test").catch(() => null);
  await cleanup("wk8 history test").catch(() => null);
  await cleanup("wk8 notes test").catch(() => null);
  await cleanup("wk8 append-only test").catch(() => null);
  await prisma.project.deleteMany({ where: { name: "Wk8 Notes Project" } }).catch(() => null);
});

describe("database: duplicate prevention", () => {
  it(
    "stores the same term only once (case-insensitive, whitespace-normalized)",
    guard(async () => {
      const first = await createKeywordRecord({ term: "Wk8   Dedupe Test", country: "US", language: "en" });
      const second = await createKeywordRecord({ term: "wk8 dedupe TEST", country: "US", language: "en" });
      expect(second.id).toBe(first.id);
      const rows = await prisma.keyword.count({ where: { term: "wk8 dedupe test" } });
      expect(rows).toBe(1);
    }),
  );
});

describe("database: historical records preserved", () => {
  it(
    "keeps every captured metric instead of overwriting",
    guard(async () => {
      await createKeywordRecord({ term: "wk8 history test", country: "US", language: "en" });
      const keyword = await prisma.keyword.findFirst({ where: { term: "wk8 history test", language: "en", country: "US" } });
      await prisma.keywordMetric.createMany({
        data: [
          { keywordId: keyword.id, source: "verified", metricKind: "search_volume", value: 100, capturedAt: new Date("2026-01-01") },
          { keywordId: keyword.id, source: "verified", metricKind: "search_volume", value: 250, capturedAt: new Date("2026-02-01") },
        ],
      });
      const rows = await prisma.keywordMetric.count({ where: { keywordId: keyword.id, metricKind: "search_volume" } });
      expect(rows).toBe(2);
    }),
  );
});

describe("database: collections", () => {
  let collectionId;

  afterAll(async () => {
    if (collectionId) await prisma.keywordCollection.deleteMany({ where: { name: "Wk8 Test Collection" } });
  });

  it(
    "prevents duplicate membership via the unique constraint",
    guard(async () => {
      await createKeywordRecord({ term: "wk8 dedupe test", country: "US", language: "en" });
      const keyword = await prisma.keyword.findFirst({ where: { term: "wk8 dedupe test", language: "en", country: "US" } });
      const collection = await createCollection({ name: "Wk8 Test Collection" });
      collectionId = collection.id;
      const addedFirst = await addKeywordsToCollection(collection.id, [keyword.id]);
      expect(addedFirst).toBe(1);
      const addedAgain = await addKeywordsToCollection(collection.id, [keyword.id]);
      expect(addedAgain).toBe(1);
      const memberships = await prisma.collectionKeyword.count({ where: { collectionId: collection.id, keywordId: keyword.id } });
      expect(memberships).toBe(1);
    }),
  );
});

describe("database: row level security", () => {
  it(
    "has RLS enabled and forced on every application table",
    guard(async () => {
      const unprotected = await prisma.$queryRaw`
        SELECT t.tablename
        FROM pg_tables t
        JOIN pg_class c ON c.relname = t.tablename
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE t.schemaname = 'public'
          AND t.tablename NOT LIKE '_prisma%'
          AND NOT (c.relrowsecurity AND c.relforcerowsecurity)
      `;
      expect(unprotected).toEqual([]);
    }),
  );

  it(
    "the application role has its own access policy on every table",
    guard(async () => {
      const tables = await prisma.$queryRaw`
        SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT LIKE '_prisma%'
      `;
      for (const { tablename } of tables) {
        const policies = await prisma.$queryRaw`
          SELECT 1 FROM pg_policies
          WHERE schemaname = 'public' AND tablename = ${tablename} AND policyname = 'keywordlab_app_access'
        `;
        expect(policies, tablename).toHaveLength(1);
      }
    }),
  );
});

describe("database: cascade deletes", () => {
  it(
    "removes child rows when a keyword is deleted but keeps keywords independent of projects",
    guard(async () => {
      const keyword = await createKeywordRecord({ term: "wk8 cascade test", country: "US", language: "en" });
      await prisma.keywordMetric.create({ data: { keywordId: keyword.id, source: "internal", metricKind: "test_probe", value: 1 } });
      await prisma.serpResult.create({ data: { keywordId: keyword.id, rank: 1, url: "https://example.com/wk8", title: "Wk8", source: "user_supplied" } });
      await prisma.keyword.delete({ where: { id: keyword.id } });
      expect(await prisma.keywordMetric.count({ where: { keywordId: keyword.id } })).toBe(0);
      expect(await prisma.serpResult.count({ where: { keywordId: keyword.id } })).toBe(0);
      expect(await prisma.keywordTrend.count({ where: { keywordId: keyword.id } })).toBe(0);
    }),
  );
});

describe("database: pagination", () => {
  it(
    "respects limit and offset for large keyword tables",
    guard(async () => {
      const pageOne = await listKeywordDatabase({ limit: 2, offset: 0 });
      const pageTwo = await listKeywordDatabase({ limit: 2, offset: 2 });
      expect(pageOne.keywords.length).toBeLessThanOrEqual(2);
      expect(pageTwo.keywords.length).toBeLessThanOrEqual(2);
      const overlap = pageOne.keywords.filter((row) => pageTwo.keywords.some((other) => other.id === row.id));
      expect(overlap).toHaveLength(0);
    }),
  );

  it(
    "reports a filtered total and non-overlapping Explorer pages",
    guard(async () => {
      const prefix = "wk8 explorer page probe";
      const terms = [`${prefix} a`, `${prefix} b`, `${prefix} c`];
      await Promise.all(terms.map((term) => createKeywordRecord({ term, country: "US", language: "en" })));
      try {
        const filters = { query: prefix, country: "US", language: "en" };
        expect(await countKeywords(filters)).toBe(3);

        const pageOne = await listKeywords({ ...filters, limit: 2, offset: 0 });
        const pageTwo = await listKeywords({ ...filters, limit: 2, offset: 2 });
        expect(pageOne).toHaveLength(2);
        expect(pageTwo).toHaveLength(1);
        const overlap = pageOne.filter((row) => pageTwo.some((other) => other.id === row.id));
        expect(overlap).toHaveLength(0);
      } finally {
        await prisma.keyword.deleteMany({ where: { term: { in: terms } } });
        await prisma.keywordResearchJob.deleteMany({ where: { query: { in: terms } } });
      }
    }),
  );
});

describe("database: append-only metric history", () => {
  it(
    "records a new internal metric capture on each analysis instead of rewriting history",
    guard(async () => {
      const term = "wk8 append-only test";
      await createKeywordRecord({ term, country: "US", language: "en" });
      const keyword = await prisma.keyword.findFirst({ where: { term, language: "en", country: "US" } });
      const countIntent = () =>
        prisma.keywordMetric.count({ where: { keywordId: keyword.id, source: "internal", metricKind: "intent" } });

      expect(await countIntent()).toBe(0);
      await analyzeKeywords({ terms: [term], country: "US", language: "en" });
      expect(await countIntent()).toBe(1);
      await analyzeKeywords({ terms: [term], country: "US", language: "en" });
      expect(await countIntent()).toBe(2);

      const rows = await prisma.keywordMetric.findMany({
        where: { keywordId: keyword.id, source: "internal", metricKind: "intent" },
        orderBy: { capturedAt: "asc" },
      });
      expect(rows.map((row) => row.textValue)).toEqual([rows[0].textValue, rows[0].textValue]);
    }),
  );
});

describe("database: guest trial", () => {
  const guestHash = "vitest-guest-limit";
  const guestHashTwo = "vitest-guest-claim";
  const email = "vitest-guest@keywordlab.local";

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email } }).catch(() => null);
    await prisma.keyword.deleteMany({ where: { guestIpHash: { in: [guestHash, guestHashTwo] } } }).catch(() => null);
  });

  it(
    "limits one guest IP to five distinct keywords without blocking other guests",
    guard(async () => {
      await prisma.keyword.deleteMany({ where: { guestIpHash: guestHash } });
      for (let index = 0; index < GUEST_KEYWORD_LIMIT; index += 1) {
        await createKeywordRecord({
          term: `vitest guest keyword ${index}`,
          country: "US",
          language: "en",
          guestIpHash: guestHash,
        });
      }
      const usage = await guestUsage(guestHash);
      expect(usage).toMatchObject({ guest: true, used: GUEST_KEYWORD_LIMIT, remaining: 0, limited: true });

      await expect(
        createKeywordRecord({
          term: "vitest guest keyword overflow",
          country: "US",
          language: "en",
          guestIpHash: guestHash,
        }),
      ).rejects.toMatchObject({ code: "guest_limit_reached" });

      // Re-saving an existing guest keyword consumes no extra quota.
      await createKeywordRecord({
        term: "vitest guest keyword 0",
        country: "US",
        language: "en",
        guestIpHash: guestHash,
      });
      expect(await guestUsage(guestHash)).toMatchObject({ used: GUEST_KEYWORD_LIMIT });

      // A different IP has its own independent quota and cannot see this one.
      const other = await createKeywordRecord({
        term: "vitest guest keyword 0",
        country: "US",
        language: "en",
        guestIpHash: guestHashTwo,
      });
      const first = await prisma.keyword.findFirst({
        where: { term: "vitest guest keyword 0", country: "US", language: "en", guestIpHash: guestHash },
      });
      expect(other.id).not.toBe(first.id);

      const visible = await listKeywords({ guestIpHash: guestHash });
      expect(visible).toHaveLength(GUEST_KEYWORD_LIMIT);
      expect(visible.every((row) => row.guestIpHash === guestHash)).toBe(true);

      // Guests can never attach a row to an account-owned project.
      await expect(
        createKeywordRecord({
          term: "vitest guest project",
          country: "US",
          language: "en",
          guestIpHash: guestHashTwo,
          projectId: "project-from-an-account",
        }),
      ).rejects.toThrow(/sign in to add keywords to a project/i);
    }),
  );

  it(
    "moves guest keywords into the account when the visitor signs up",
    guard(async () => {
      await prisma.keyword.deleteMany({ where: { guestIpHash: guestHashTwo } });
      await prisma.user.deleteMany({ where: { email } });
      const user = await prisma.user.create({ data: { email, name: "Vitest Guest" } });
      for (let index = 0; index < 3; index += 1) {
        await createKeywordRecord({
          term: `vitest claim keyword ${index}`,
          country: "US",
          language: "en",
          guestIpHash: guestHashTwo,
        });
      }
      const result = await claimGuestKeywords({ userId: user.id, guestIpHashValue: guestHashTwo });
      expect(result).toEqual({ claimed: 3, merged: 0 });

      const owned = await listKeywords({ userId: user.id });
      expect(owned).toHaveLength(3);
      expect(owned.every((row) => row.userId === user.id && row.guestIpHash === null)).toBe(true);
      expect(await guestUsage(guestHashTwo)).toMatchObject({ used: 0, limited: false });
    }),
  );
});

describe("database: project keyword notes and tags", () => {
  it(
    "stores normalized notes and tags on the project link, not the keyword",
    guard(async () => {
      const project = await prisma.project.create({ data: { name: "Wk8 Notes Project", market: "US" } });
      const keyword = await createKeywordRecord({ term: "wk8 notes test", country: "US", language: "en", projectId: project.id });
      const updated = await updateProjectKeywordMeta({
        projectId: project.id,
        keywordId: keyword.id,
        notes: "  Worth a comparison post  ",
        tags: "Quick Win, quick win, Content Idea",
      });
      expect(updated.notes).toBe("Worth a comparison post");
      expect(updated.tags).toEqual(["quick win", "content idea"]);

      // A tags-only update must not clear the note, and vice versa.
      const tagsOnly = await updateProjectKeywordMeta({ projectId: project.id, keywordId: keyword.id, tags: ["buyer intent"] });
      expect(tagsOnly.notes).toBe("Worth a comparison post");
      expect(tagsOnly.tags).toEqual(["buyer intent"]);

      const notesOnly = await updateProjectKeywordMeta({ projectId: project.id, keywordId: keyword.id, notes: "" });
      expect(notesOnly.notes).toBeNull();
      expect(notesOnly.tags).toEqual(["buyer intent"]);

      const row = await prisma.projectKeyword.findUnique({
        where: { projectId_keywordId: { projectId: project.id, keywordId: keyword.id } },
      });
      expect(row.tags).toEqual(["buyer intent"]);
    }),
  );

  it(
    "refuses metadata for a keyword that is not saved in the project",
    guard(async () => {
      const project = await prisma.project.create({ data: { name: "Wk8 Notes Project", market: "US" } });
      const keyword = await createKeywordRecord({ term: "wk8 notes test", country: "US", language: "en" });
      await expect(
        updateProjectKeywordMeta({ projectId: project.id, keywordId: keyword.id, notes: "orphan" }),
      ).rejects.toThrow(/saved in this project/i);
    }),
  );
});
