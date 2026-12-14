// HTTP-level end-to-end walk of the full application against the dev server.
// Usage: npm run dev (in another terminal) then npm run test:e2e
const BASE = process.env.E2E_BASE || "http://localhost:3000";

const failures = [];
const checks = [];

function check(name, pass, detail = "") {
  checks.push({ name, pass });
  if (!pass) failures.push(`${name}${detail ? ` — ${detail}` : ""}`);
}

async function json(path, options = {}) {
  const response = await fetch(`${BASE}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const NAV_PAGES = [
  "/", "/privacy", "/overview", "/explorer", "/suggestions", "/trends", "/difficulty", "/clustering",
  "/serp", "/competitors", "/database", "/projects", "/saved", "/reports", "/settings",
];

const main = async () => {
  console.log(`E2E walk against ${BASE}`);
  await json("/api/dev/rate-limit-reset", { method: "POST" }).catch(() => null);

  // 1. Every UI page renders.
  for (const page of NAV_PAGES) {
    const response = await fetch(`${BASE}${page}`);
    check(`page ${page} renders`, response.status === 200, `HTTP ${response.status}`);
  }

  // 2. Health + database connectivity.
  const health = await json("/api/health");
  check("health reports connected DB", health.status === 200 && health.body.database === "connected");

  // 3. Keyword save flow with duplicate prevention.
  const uniqueTerm = `e2e probe ${Date.now()}`;
  const created = await json("/api/keywords", { method: "POST", body: JSON.stringify({ term: uniqueTerm, country: "US", language: "en" }) });
  check("keyword save returns 201", created.status === 201, JSON.stringify(created.body?.error || ""));
  const duplicate = await json("/api/keywords", { method: "POST", body: JSON.stringify({ term: uniqueTerm.toUpperCase(), country: "US", language: "en" }) });
  check("duplicate save reuses same keyword", duplicate.body?.keyword?.id === created.body?.keyword?.id);

  // 4. Keyword database reflects the new keyword with provenance fields.
  const database = await json(`/api/database?query=${encodeURIComponent(uniqueTerm)}&country=US`);
  check("database search finds new keyword", database.body?.keywords?.length === 1);
  check("database row carries freshness state", database.body?.keywords?.[0]?.freshness?.search_volume?.state === "missing");

  const databasePage = await json("/api/database?limit=1&offset=0");
  check(
    "database exposes pagination metadata",
    databasePage.body?.limit === 1
      && databasePage.body?.offset === 0
      && typeof databasePage.body?.total === "number",
  );

  const explorerPage = await json("/api/keywords?limit=1&offset=0");
  check(
    "explorer exposes pagination metadata",
    explorerPage.body?.limit === 1
      && explorerPage.body?.offset === 0
      && typeof explorerPage.body?.total === "number"
      && explorerPage.body?.keywords?.length <= 1,
  );

  // 4b. XLSX export returns a real Excel container (ZIP magic bytes).
  const xlsx = await fetch(`${BASE}/api/export?scope=database&format=xlsx&query=${encodeURIComponent(uniqueTerm)}`);
  const xlsxBytes = new Uint8Array(await xlsx.arrayBuffer());
  check(
    "xlsx export returns a real workbook",
    xlsx.status === 200
      && (xlsx.headers.get("Content-Type") || "").includes("spreadsheetml")
      && xlsxBytes[0] === 0x50
      && xlsxBytes[1] === 0x4b,
  );

  // 5. Detail endpoint.
  const detail = await json(`/api/database/keyword?term=${encodeURIComponent(uniqueTerm)}&country=US`);
  check("keyword detail found", detail.status === 200 && detail.body.term === uniqueTerm);

  // 5b. Discovery accepts the exact payload the Suggestions UI sends:
  // seeds is a textarea string, not an array. Regression guard for the
  // broken seed-to-discovery workflow.
  const uiDiscovery = await json("/api/discovery", { method: "POST", body: JSON.stringify({
    seeds: `e2e seed one\n${uniqueTerm}`,
    country: "US",
    language: "en",
    modes: ["related"],
    providers: ["local_combinations"],
  }) });
  check("UI-shaped seed textarea runs discovery", uiDiscovery.status === 200 && uiDiscovery.body?.seeds?.length === 2, JSON.stringify(uiDiscovery.body?.error || ""));

  // 6. Collections lifecycle.
  const collection = await json("/api/collections", { method: "POST", body: JSON.stringify({ name: `E2E Collection ${Date.now()}` }) });
  check("collection created", collection.status === 200 && Boolean(collection.body?.collection?.id));
  if (collection.body?.collection?.id) {
    const collectionId = collection.body.collection.id;
    const added = await json("/api/collections", { method: "POST", body: JSON.stringify({ action: "add", collectionId, keywordIds: [created.body.keyword.id] }) });
    check("keyword added to collection", added.body?.count === 1);
    const contents = await json(`/api/collections/${collectionId}`);
    check("collection contents listed", contents.body?.keywords?.length === 1);
    const deleted = await json("/api/collections", { method: "POST", body: JSON.stringify({ action: "delete", collectionId }) });
    check("collection deleted", deleted.body?.ok === true);
  }

  // 7. SERP import → history → analyze → honest no-provider lookup.
  const imported = await json("/api/serp/import", { method: "POST", body: JSON.stringify({
    term: uniqueTerm,
    country: "US",
    text: "1. https://example.com/e2e | E2E Probe Title\n2. https://example.org/e2e",
  }) });
  check("serp import stores rows", imported.body?.stored === 2);
  const history = await json(`/api/serp/history?term=${encodeURIComponent(uniqueTerm)}&country=US`);
  check("serp history has one snapshot", history.body?.snapshotCount === 1);
  const analysis = await json("/api/serp/analyze", { method: "POST", body: JSON.stringify({ term: uniqueTerm, country: "US" }) });
  check("top-page analysis runs", analysis.body?.analyzed === true && analysis.body.pages.length === 2);
  const lookup = await json("/api/serp", { method: "POST", body: JSON.stringify({ term: uniqueTerm, country: "US" }) });
  check("live lookup honest without provider", lookup.body?.configured === false);

  // 8. Clustering runs over stored keywords.
  const clusters = await json("/api/intelligence/clusters", { method: "POST", body: JSON.stringify({ mode: "phrase" }) });
  check("clustering returns groups", Array.isArray(clusters.body?.groups));

  // 9. Background job queue honest processing.
  await json("/api/jobs", { method: "POST", body: JSON.stringify({ type: "metrics_refresh", term: uniqueTerm, country: "US" }) });
  const jobsRun = await json("/api/jobs/run", { method: "POST", body: JSON.stringify({ limit: 5 }) });
  check("job processed with status", Array.isArray(jobsRun.body?.processed) && jobsRun.body.processed.every((job) => ["stored", "failed"].includes(job.status)));

  // 10. Error states are JSON, not stack traces.
  const invalid = await json("/api/serp/import", { method: "POST", body: JSON.stringify({ term: uniqueTerm, country: "XX", text: "https://example.com/x" }) });
  check("invalid market rejected cleanly", invalid.status === 400 && invalid.body.error === "Choose a supported market.");

  // 11. Cleanup: remove the e2e keyword. The DELETE API expects { ids: [...] },
  // and the check must verify the deletion actually happened.
  const cleanup = await json(`/api/keywords?query=${encodeURIComponent(uniqueTerm)}`);
  const createdKeyword = (cleanup.body?.keywords || []).find((keyword) => keyword.term === uniqueTerm);
  if (createdKeyword) {
    const removed = await json("/api/keywords", { method: "DELETE", body: JSON.stringify({ ids: [createdKeyword.id] }) });
    check("cleanup removes the e2e keyword", removed.status === 200 && removed.body?.removed === 1, JSON.stringify(removed.body));
  } else {
    check("cleanup removes the e2e keyword", false, "created keyword was not found for cleanup");
  }

  const passed = checks.filter((entry) => entry.pass).length;
  console.log(`\n${passed}/${checks.length} checks passed.`);
  if (failures.length > 0) {
    console.log("Failures:");
    for (const failure of failures) console.log(`  - ${failure}`);
    process.exit(1);
  } else {
    console.log("E2E walk PASSED.");
  }
};

main().catch((error) => {
  console.error("E2E walk crashed:", error);
  process.exit(1);
});
