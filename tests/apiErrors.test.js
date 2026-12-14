import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetRateLimits } from "@/lib/rateLimit";

// Every route handler below is exercised with a mocked data layer so we can
// force Prisma-style failures and prove that no internal text reaches the
// response body. Validation errors stay user-facing.
const mocks = vi.hoisted(() => ({
  runBulkDiscovery: vi.fn(),
  parseSeeds: vi.fn(),
  createKeywordRecord: vi.fn(),
  deleteKeywords: vi.fn(),
  listKeywords: vi.fn(),
  countKeywords: vi.fn(),
  fetchTermMetrics: vi.fn(),
  analyzeKeywords: vi.fn(),
  createProjectRecord: vi.fn(),
  listProjects: vi.fn(),
  listSavedKeywords: vi.fn(),
  removeProjectKeywords: vi.fn(),
  updateProjectKeywordMeta: vi.fn(),
  buildExport: vi.fn(),
  runSerpLookup: vi.fn(),
  analyzeTopPages: vi.fn(),
  importSerp: vi.fn(),
  parseUserSerpInput: vi.fn(),
  gscKeywordDiscovery: vi.fn(),
  gscPositionHistory: vi.fn(),
  trendsForKeyword: vi.fn(),
  refreshTrends: vi.fn(),
  runQueuedJobs: vi.fn(),
  projectFindUnique: vi.fn(),
}));

vi.mock("@/lib/discovery", () => ({
  runBulkDiscovery: mocks.runBulkDiscovery,
  parseSeeds: mocks.parseSeeds,
  MAX_BULK_SEEDS: 10,
}));

vi.mock("@/lib/keywords", () => ({
  createKeywordRecord: mocks.createKeywordRecord,
  deleteKeywords: mocks.deleteKeywords,
  deleteAllKeywords: vi.fn(),
  listKeywords: mocks.listKeywords,
  countKeywords: mocks.countKeywords,
}));

vi.mock("@/lib/apiAuth", () => ({
  currentUser: async () => ({ id: "test-user", email: "test@example.com" }),
  unauthenticated: () => new Response(JSON.stringify({ error: "Sign in to continue." }), { status: 401 }),
}));

vi.mock("@/lib/metrics", () => ({
  fetchTermMetrics: mocks.fetchTermMetrics,
}));

vi.mock("@/lib/intelligence", () => ({
  analyzeKeywords: mocks.analyzeKeywords,
}));

vi.mock("@/lib/projects", () => ({
  createProjectRecord: mocks.createProjectRecord,
  listProjects: mocks.listProjects,
  listSavedKeywords: mocks.listSavedKeywords,
  removeProjectKeywords: mocks.removeProjectKeywords,
  updateProjectKeywordMeta: mocks.updateProjectKeywordMeta,
}));

vi.mock("@/lib/export", () => ({
  buildExport: mocks.buildExport,
  EXPORT_NOTICE: "Export notice.",
}));

vi.mock("@/lib/serp", () => ({
  runSerpLookup: mocks.runSerpLookup,
  analyzeTopPages: mocks.analyzeTopPages,
  importSerp: mocks.importSerp,
  parseUserSerpInput: mocks.parseUserSerpInput,
  gscKeywordDiscovery: mocks.gscKeywordDiscovery,
  gscPositionHistory: mocks.gscPositionHistory,
  MAX_IMPORT_ROWS: 50,
}));

vi.mock("@/lib/trends", () => ({
  trendsForKeyword: mocks.trendsForKeyword,
  refreshTrends: mocks.refreshTrends,
  TRENDS_NOTICE: "Trends notice.",
}));

vi.mock("@/lib/jobs", () => ({
  runQueuedJobs: mocks.runQueuedJobs,
}));

vi.mock("@/lib/db", () => ({
  prisma: { project: { findUnique: mocks.projectFindUnique } },
}));

const { POST: discover } = await import("@/app/api/discovery/route");
const { POST: saveDiscovery } = await import("@/app/api/discovery/save/route");
const { POST: saveKeyword, DELETE: deleteKeyword } = await import("@/app/api/keywords/route");
const { POST: fetchMetrics } = await import("@/app/api/metrics/route");
const { POST: analyze } = await import("@/app/api/intelligence/route");
const { POST: createProject } = await import("@/app/api/projects/route");
const { DELETE: removeSaved } = await import("@/app/api/saved/route");
const { GET: exportData } = await import("@/app/api/export/route");
const { POST: serpLookup } = await import("@/app/api/serp/route");
const { POST: serpAnalyze } = await import("@/app/api/serp/analyze/route");
const { POST: serpImport } = await import("@/app/api/serp/import/route");
const { POST: refreshTrends } = await import("@/app/api/trends/route");
const { POST: runJobs } = await import("@/app/api/jobs/run/route");
const { POST: gsc } = await import("@/app/api/competitors/gsc/route");

const PRISMA_FAILURE = new Error("Invalid `prisma.keyword.findMany()` invocation");
const NETWORK_FAILURE = new Error("connect ECONNREFUSED 127.0.0.1:5432");

function jsonRequest(body, method = "POST") {
  return new Request("http://localhost/api/test", {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  resetRateLimits();
  vi.clearAllMocks();
  mocks.parseUserSerpInput.mockReturnValue({ rows: [], invalid: [] });
});

describe("API internal error masking", () => {
  const routes = [
    ["discovery", () => discover(jsonRequest({ seeds: "alpha beta", country: "US", language: "en" })), mocks.runBulkDiscovery, "Discovery failed."],
    ["keyword save", () => saveKeyword(jsonRequest({ term: "alpha beta", country: "US", language: "en" })), mocks.createKeywordRecord, "Could not save keyword."],
    ["keyword delete", () => deleteKeyword(jsonRequest({ ids: ["keyword-1"] })), mocks.deleteKeywords, "Could not remove keywords."],
    ["metrics", () => fetchMetrics(jsonRequest({ terms: ["alpha beta"], country: "US", language: "en" })), mocks.fetchTermMetrics, "Could not fetch metrics."],
    ["intelligence", () => analyze(jsonRequest({ terms: ["alpha beta"], country: "US", language: "en" })), mocks.analyzeKeywords, "Intelligence analysis failed."],
    ["project create", () => createProject(jsonRequest({ name: "Test project", market: "US" })), mocks.createProjectRecord, "Could not create project."],
    ["saved delete", () => removeSaved(jsonRequest({ projectId: "project-1", keywordIds: ["keyword-1"] })), mocks.removeProjectKeywords, "Could not remove saved keywords."],
    ["export", () => exportData(new Request("http://localhost/api/export?scope=database")), mocks.buildExport, "Could not build the export."],
    ["SERP lookup", () => serpLookup(jsonRequest({ term: "alpha beta" })), mocks.runSerpLookup, "SERP lookup failed."],
    ["SERP analysis", () => serpAnalyze(jsonRequest({ term: "alpha beta" })), mocks.analyzeTopPages, "Analysis failed."],
    ["SERP import", () => serpImport(jsonRequest({ term: "alpha beta", text: "https://example.com" })), mocks.importSerp, "Import failed."],
    ["trends refresh", () => refreshTrends(jsonRequest({ term: "alpha beta" })), mocks.refreshTrends, "Trends refresh failed."],
    ["job processing", () => runJobs(jsonRequest({})), mocks.runQueuedJobs, "Job processing failed."],
    ["Search Console", () => gsc(jsonRequest({ action: "positions", term: "alpha beta" })), mocks.gscPositionHistory, "Search Console request failed."],
  ];

  it.each(routes)("masks Prisma internals for %s", async (_name, call, dataLayer, fallback) => {
    dataLayer.mockRejectedValueOnce(PRISMA_FAILURE);
    const response = await call();
    const body = await response.json();
    expect(response.status).toBe(503);
    expect(body.error).toBe(fallback);
    expect(body.error).not.toMatch(/prisma|invocation/i);
  });

  it("masks non-Prisma internal errors that are not validation messages", async () => {
    mocks.createKeywordRecord.mockRejectedValueOnce(NETWORK_FAILURE);
    const response = await saveKeyword(jsonRequest({ term: "alpha beta", country: "US", language: "en" }));
    const body = await response.json();
    expect(response.status).toBe(503);
    expect(body.error).toBe("Could not save keyword.");
    expect(body.error).not.toMatch(/ECONNREFUSED|5432/);
  });
});

describe("API validation errors stay user-facing", () => {
  const validations = [
    ["discovery", () => discover(jsonRequest({ seeds: "", country: "US", language: "en" })), mocks.runBulkDiscovery, "Enter a seed keyword between 2 and 80 characters."],
    ["project create", () => createProject(jsonRequest({ name: "x", market: "US" })), mocks.createProjectRecord, "Project name must be between 2 and 80 characters."],
    ["metrics", () => fetchMetrics(jsonRequest({ terms: [], country: "US", language: "en" })), mocks.fetchTermMetrics, "Provide at least one keyword."],
    ["keyword save", () => saveKeyword(jsonRequest({ term: "alpha beta", country: "XX", language: "en" })), mocks.createKeywordRecord, "Choose a supported market."],
    ["Search Console", () => gsc(jsonRequest({ action: "positions", term: "alpha beta" })), mocks.gscPositionHistory, "No stored keywords match. Check the spelling and market."],
  ];

  it.each(validations)("passes %s validation through with status 400", async (_name, call, dataLayer, message) => {
    dataLayer.mockRejectedValueOnce(new Error(message));
    const response = await call();
    const body = await response.json();
    expect(response.status).toBe(400);
    expect(body.error).toBe(message);
  });

  it("masks internal errors for individual failed bulk saves", async () => {
    mocks.createKeywordRecord.mockRejectedValueOnce(PRISMA_FAILURE);
    const response = await saveDiscovery(jsonRequest({
      terms: ["alpha beta"],
      country: "US",
      language: "en",
    }));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.saved).toBe(0);
    expect(body.skipped).toBe(1);
    expect(body.errors).toEqual(["Could not save this keyword."]);
  });

  it("keeps validation text for individual failed bulk saves", async () => {
    const validation = "Enter a keyword between 2 and 120 characters.";
    mocks.createKeywordRecord.mockRejectedValueOnce(new Error(validation));
    const response = await saveDiscovery(jsonRequest({
      terms: ["alpha beta"],
      country: "US",
      language: "en",
    }));
    const body = await response.json();
    expect(body.errors).toEqual([validation]);
  });
});
