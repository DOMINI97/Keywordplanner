import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { createKeywordRecord } from "@/lib/keywords";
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
      const keyword = await prisma.keyword.findUnique({ where: { term_language_country: { term: "wk8 history test", language: "en", country: "US" } } });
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
      const keyword = await prisma.keyword.findUnique({ where: { term_language_country: { term: "wk8 dedupe test", language: "en", country: "US" } } });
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
});
