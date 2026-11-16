"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, EmptyState, Loading, PageHeader, SelectField, TextField, DataTable } from "@/components/ui";
import { MARKETS } from "@/lib/markets";

const COUNTRY_OPTIONS = MARKETS.map((market) => ({ value: market.code, label: market.label }));
const KIND_LABELS = {
  search_volume: "Volume",
  competition: "Competition",
  competition_index: "Comp. index",
  bid_low: "Bid low",
  bid_high: "Bid high",
  interest_index: "Interest",
  gsc_impressions: "GSC impressions",
  gsc_clicks: "GSC clicks",
  gsc_position: "GSC position",
};

function FreshnessChip({ state }) {
  const tones = {
    fresh: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200",
    stale: "bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200",
    missing: "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400",
  };
  const labels = { fresh: "fresh", stale: "stale", missing: "no data" };
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${tones[state] || tones.missing}`}>{labels[state] || state}</span>;
}

export default function DatabasePage() {
  const [rows, setRows] = useState(null);
  const [total, setTotal] = useState(0);
  const [query, setQuery] = useState("");
  const [country, setCountry] = useState("");
  const [collections, setCollections] = useState(null);
  const [newCollection, setNewCollection] = useState("");
  const [selected, setSelected] = useState(new Set());
  const [detail, setDetail] = useState(null);
  const [compare, setCompare] = useState(null);
  const [jobs, setJobs] = useState(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const loadDatabase = useCallback(async (searchQuery = query, searchCountry = country) => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (searchQuery.trim()) params.set("query", searchQuery.trim());
      if (searchCountry) params.set("country", searchCountry);
      const response = await fetch(`/api/database?${params.toString()}`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Database query failed");
      setRows(body.keywords);
      setTotal(body.total);
      setNotice(body.notice);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [query, country]);

  const loadCollections = useCallback(async () => {
    try {
      const response = await fetch("/api/collections");
      const body = await response.json();
      setCollections(body.collections || []);
    } catch {
      setCollections([]);
    }
  }, []);

  const loadJobs = useCallback(async () => {
    try {
      const response = await fetch("/api/jobs");
      const body = await response.json();
      setJobs(body);
    } catch {
      setJobs(null);
    }
  }, []);

  async function openDetail(term, rowCountry, rowLanguage) {
    setError("");
    try {
      const response = await fetch(`/api/database/keyword?term=${encodeURIComponent(term)}&country=${rowCountry}&language=${rowLanguage}`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Detail failed");
      setDetail(body);
    } catch (err) {
      setError(err.message);
    }
  }

  async function openCompare(term) {
    setError("");
    try {
      const response = await fetch(`/api/database/compare?compare=${encodeURIComponent(term)}`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Comparison failed");
      setCompare(body);
    } catch (err) {
      setError(err.message);
    }
  }

  async function createCollection(event) {
    event.preventDefault();
    if (newCollection.trim().length < 2) return;
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/collections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newCollection, keywordIds: [...selected] }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not create collection");
      setNotice(`Collection “${body.collection.name}” created${selected.size > 0 ? ` with ${selected.size} selected keyword(s)` : ""}.`);
      setNewCollection("");
      await Promise.all([loadCollections(), loadDatabase()]);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function addToCollection(collectionId) {
    if (selected.size === 0) {
      setError("Select keywords first.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/collections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "add", collectionId, keywordIds: [...selected] }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not update collection");
      setNotice(`Added ${body.count} keyword(s) to the collection.`);
      await Promise.all([loadCollections(), loadDatabase()]);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function queueJob(type, term, jobCountry) {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, term, country: jobCountry }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Job creation failed");
      setNotice(body.notice);
      await loadJobs();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function processJobs() {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/jobs/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ limit: 5 }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Job processing failed");
      setNotice(body.notice);
      await Promise.all([loadJobs(), loadDatabase()]);
      setDetail(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function toggleSelected(id) {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  useEffect(() => {
    loadDatabase("", "");
    loadCollections();
    loadJobs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Keyword Database"
        description="Your reusable keyword intelligence database: history, monthly metrics, freshness indicators, collections, and background research jobs."
      />

      <form
        onSubmit={(event) => {
          event.preventDefault();
          loadDatabase();
        }}
        className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:grid-cols-[1fr_auto_auto]"
      >
        <TextField label="Search terms" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="e.g. shoes" />
        <SelectField
          label="Market"
          value={country}
          onChange={(event) => {
            setCountry(event.target.value);
            loadDatabase(query, event.target.value);
          }}
          options={[{ value: "", label: "All markets" }, ...COUNTRY_OPTIONS]}
        />
        <Button type="submit" className="self-end" disabled={loading}>Search</Button>
      </form>

      {loading ? <Loading label="Loading…" /> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="info">{notice}</Alert> : null}

      {rows !== null ? (
        <Card title={`Keywords (${rows.length} shown of ${total})`}>
          {rows.length === 0 ? (
            <EmptyState title="Nothing matches.">Adjust the filters or discover and save keywords first.</EmptyState>
          ) : (
            <>
              <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>{selected.size} selected</span>
                {selected.size > 0 ? (
                  <button onClick={() => setSelected(new Set())} className="underline">clear selection</button>
                ) : null}
              </div>
              <DataTable
                columns={[
                  {
                    header: "",
                    cell: (row) => (
                      <input
                        type="checkbox"
                        checked={selected.has(row.id)}
                        onChange={() => toggleSelected(row.id)}
                        className="h-4 w-4"
                        aria-label={`Select ${row.term}`}
                      />
                    ),
                  },
                  { header: "Keyword", cell: (row) => (
                    <button onClick={() => openDetail(row.term, row.country, row.language)} className="font-medium underline decoration-dotted">
                      {row.term}
                    </button>
                  ) },
                  { header: "Market", cell: (row) => `${row.country}/${row.language}` },
                  { header: "Volume", cell: (row) => (
                    <span className="flex items-center gap-1">
                      {row.searchVolume ?? (
                        row.volumeEstimate?.state === "estimated" ? (
                          <span title={row.volumeEstimate.methodology} className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-900 dark:bg-amber-900 dark:text-amber-100">
                            est. {row.volumeEstimate.range.min.toLocaleString()}–{row.volumeEstimate.range.max.toLocaleString()} (very low confidence)
                          </span>
                        ) : "—"
                      )}
                      <FreshnessChip state={row.freshness.search_volume?.state || "missing"} />
                    </span>
                  ) },
                  { header: "Competition", cell: (row) => row.competition ?? "—" },
                  { header: "Interest", cell: (row) => (
                    <span className="flex items-center gap-1">
                      {row.interestIndex ?? "—"}
                      <FreshnessChip state={row.freshness.interest_index?.state || "missing"} />
                    </span>
                  ) },
                  { header: "Collections", cell: (row) => row.collections.map((collection) => collection.name).join(", ") || "—" },
                  { header: "History", cell: (row) => (
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {row.serpSnapshots} SERP · {row.trendPoints} trend pts
                    </span>
                  ) },
                  { header: "Actions", cell: (row) => (
                    <span className="flex gap-2 text-xs">
                      <button onClick={() => openCompare(row.term)} className="underline">compare markets</button>
                      <button onClick={() => queueJob("metrics_refresh", row.term, row.country)} className="underline">refresh metrics</button>
                      <button onClick={() => queueJob("trends_refresh", row.term, row.country)} className="underline">refresh trends</button>
                    </span>
                  ) },
                ]}
                rows={rows}
                getRowKey={(row) => row.id}
              />
            </>
          )}
        </Card>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Collections">
          <form onSubmit={createCollection} className="flex items-end gap-2">
            <TextField label="New collection name" value={newCollection} onChange={(event) => setNewCollection(event.target.value)} placeholder="e.g. Q1 targets" />
            <Button type="submit" className="self-end" disabled={loading || newCollection.trim().length < 2}>Create</Button>
          </form>
          {collections === null ? (
            <Loading label="Loading collections…" />
          ) : collections.length === 0 ? (
            <EmptyState title="No collections yet.">Create one above — with selected keywords pre-added if any are checked.</EmptyState>
          ) : (
            <ul className="mt-4 space-y-2 text-sm">
              {collections.map((collection) => (
                <li key={collection.id} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-800">
                  <div>
                    <p className="font-medium">{collection.name}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{collection.keywordCount} keyword(s)</p>
                  </div>
                  <div className="flex gap-2 text-xs">
                    <button onClick={() => addToCollection(collection.id)} className="underline" disabled={loading || selected.size === 0}>add selected</button>
                    <button
                      onClick={async () => {
                        await fetch("/api/collections", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ action: "delete", collectionId: collection.id }),
                        });
                        await Promise.all([loadCollections(), loadDatabase()]);
                      }}
                      className="underline text-rose-600 dark:text-rose-400"
                    >
                      delete
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Background research jobs">
          <div className="flex items-center justify-between">
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Queue refreshes per keyword; process runs sequentially with provider-friendly spacing.
            </p>
            <Button onClick={processJobs} disabled={loading || !jobs?.queued}>Process queue ({jobs?.queued ?? 0})</Button>
          </div>
          {jobs === null ? (
            <Loading label="Loading jobs…" />
          ) : jobs.jobs.length === 0 ? (
            <EmptyState title="No research jobs yet.">Queue one from the keyword table actions.</EmptyState>
          ) : (
            <ul className="mt-4 space-y-2 text-sm">
              {jobs.jobs.slice(0, 8).map((job) => (
                <li key={job.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-800">
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs dark:bg-slate-800">{job.type}</span>
                  <span className="font-medium">{job.query}</span>
                  <span className="text-xs text-slate-500 dark:text-slate-400">{job.market}</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs ${
                    job.status === "stored" ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200"
                    : job.status === "failed" ? "bg-rose-100 text-rose-800 dark:bg-rose-900 dark:text-rose-200"
                    : "bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200"
                  }`}>{job.status}</span>
                  {job.error ? <span className="w-full truncate text-xs text-rose-600 dark:text-rose-400">{job.error}</span> : null}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {detail ? (
        <Card title={`History: ${detail.term} (${detail.country}/${detail.language})`}>
          <div className="grid gap-4 md:grid-cols-2">
            {detail.summary?.volumeEstimate?.state === "estimated" ? (
              <div className="md:col-span-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100">
                <p className="font-medium">Search volume estimate (not verified)</p>
                <p>Range {detail.summary.volumeEstimate.range.min.toLocaleString()}–{detail.summary.volumeEstimate.range.max.toLocaleString()}/month · confidence: {detail.summary.volumeEstimate.confidence}{detail.summary.volumeEstimate.stale ? " · based on stale interest data" : ""}</p>
                <p className="mt-1">{detail.summary.volumeEstimate.methodology}</p>
                <p className="mt-1 text-amber-700 dark:text-amber-200">
                  Input: interest index {detail.summary.volumeEstimate.inputs[0]?.value} (source {detail.summary.volumeEstimate.inputs[0]?.source}, captured {new Date(detail.summary.volumeEstimate.inputs[0]?.capturedAt).toLocaleString()})
                </p>
              </div>
            ) : null}
            <div>
              <h3 className="text-sm font-semibold">Metric history</h3>
              {detail.metricsHistory.length === 0 ? (
                <EmptyState title="No metrics stored.">Refresh metrics to record history.</EmptyState>
              ) : (
                <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto text-xs">
                  {detail.metricsHistory.map((entry, index) => (
                    <li key={index} className="flex items-center justify-between rounded border border-slate-100 px-2 py-1 dark:border-slate-800">
                      <span>{KIND_LABELS[entry.metricKind] || entry.metricKind}</span>
                      <span>{entry.value ?? entry.textValue ?? "—"}</span>
                      <span className="text-slate-400">{entry.source}</span>
                      <span className="text-slate-500 dark:text-slate-400">{new Date(entry.capturedAt).toLocaleString()}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h3 className="text-sm font-semibold">Search history</h3>
              {detail.searchHistory.length === 0 ? (
                <EmptyState title="No research jobs for this term yet.">Queued jobs will appear here with their status.</EmptyState>
              ) : (
                <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto text-xs">
                  {detail.searchHistory.map((entry, index) => (
                    <li key={index} className="flex items-center justify-between rounded border border-slate-100 px-2 py-1 dark:border-slate-800">
                      <span>{entry.status}</span>
                      <span>{entry.provider || "—"}</span>
                      <span className="text-slate-500 dark:text-slate-400">{new Date(entry.createdAt).toLocaleString()}</span>
                      {entry.error ? <span className="w-full truncate text-rose-600 dark:text-rose-400">{entry.error}</span> : null}
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                {detail.serpSnapshots} SERP snapshot row(s) · trends: {Object.entries(detail.trends).map(([source, points]) => `${source} (${points.length})`).join(", ") || "none yet"}
              </p>
            </div>
          </div>
        </Card>
      ) : null}

      {compare ? (
        <Card title={`Country comparison: ${compare.term}`}>
          <DataTable
            columns={[
              { header: "Market", cell: (row) => `${row.country}/${row.language}` },
              { header: "Volume", cell: (row) => row.searchVolume ?? (row.volumeEstimate?.state === "estimated" ? `est. ${row.volumeEstimate.range.min.toLocaleString()}–${row.volumeEstimate.range.max.toLocaleString()}` : "—") },
              { header: "Competition", cell: (row) => row.competition ?? "—" },
              { header: "Interest", cell: (row) => row.interestIndex ?? "—" },
              { header: "Volume freshness", cell: (row) => <FreshnessChip state={row.freshness.search_volume?.state || "missing"} /> },
              { header: "Interest freshness", cell: (row) => <FreshnessChip state={row.freshness.interest_index?.state || "missing"} /> },
              { header: "Last updated", cell: (row) => (row.lastUpdated ? new Date(row.lastUpdated).toLocaleString() : "—") },
            ]}
            rows={compare.markets}
            getRowKey={(row) => row.country}
          />
          <Alert tone="info">{compare.notice}</Alert>
        </Card>
      ) : null}
    </div>
  );
}
