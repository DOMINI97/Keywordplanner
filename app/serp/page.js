"use client";

import { useEffect, useState } from "react";
import { Alert, Button, Card, EmptyState, Loading, PageHeader, SelectField, TextField, DataTable } from "@/components/ui";
import { MARKETS } from "@/lib/markets";
import { labelSerpSource } from "@/lib/sources";

const COUNTRY_OPTIONS = MARKETS.map((market) => ({ value: market.code, label: market.label }));

function SourceChip({ source }) {
  const tones = {
    external_provider: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200",
    gsc: "bg-sky-100 text-sky-800 dark:bg-sky-900 dark:text-sky-200",
    imported: "bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200",
    user_supplied: "bg-violet-100 text-violet-800 dark:bg-violet-900 dark:text-violet-200",
  };
  return (
    <span className={`rounded-full px-2 py-1 text-xs font-medium ${tones[source] || "bg-slate-100 text-slate-700 dark:bg-midnight-800 dark:text-slate-300"}`}>
      {labelSerpSource(source)}
    </span>
  );
}

export default function SerpPage() {
  const [status, setStatus] = useState(null);
  const [term, setTerm] = useState("");
  const [country, setCountry] = useState("US");
  const [force, setForce] = useState(false);
  const [importText, setImportText] = useState("");
  const [history, setHistory] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [notice, setNotice] = useState("");
  const [noticeTone, setNoticeTone] = useState("info");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function loadStatus() {
    try {
      const response = await fetch("/api/serp/status");
      setStatus(await response.json());
    } catch {
      setStatus(null);
    }
  }

  async function loadHistory(selectedTerm = term, selectedCountry = country) {
    if (selectedTerm.trim().length < 2) {
      setHistory(null);
      return;
    }
    try {
      const response = await fetch(`/api/serp/history?term=${encodeURIComponent(selectedTerm.trim())}&country=${selectedCountry}`);
      const body = await response.json();
      setHistory(response.ok ? body : null);
      if (!response.ok) setNotice(body.error || "");
    } catch {
      setHistory(null);
    }
  }

  async function runLookup(event) {
    event.preventDefault();
    setLoading(true);
    setError("");
    setNotice("");
    setNoticeTone("info");
    setAnalysis(null);
    try {
      const response = await fetch("/api/serp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ term, country, force }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Lookup failed");
      setNotice(body.notice || "");
      setNoticeTone(body.error ? "error" : "info");
      await loadHistory();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function runImport(event) {
    event.preventDefault();
    setLoading(true);
    setError("");
    setNotice("");
    setNoticeTone("info");
    setAnalysis(null);
    try {
      const response = await fetch("/api/serp/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ term, country, text: importText }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Import failed");
      setNotice(`Imported ${body.stored} ranking URLs (${body.sourceLabel}). Skipped ${body.skipped} invalid lines.`);
      setImportText("");
      await loadHistory();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function runAnalysis() {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/serp/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ term, country }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Analysis failed");
      setAnalysis(body);
      setNotice(body.notice || "");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function clearHistory() {
    if (!history) return;
    if (!window.confirm(`Clear the SERP history for "${history.keyword.term}"? The keyword stays saved, but all snapshots are removed.`)) return;
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/keywords/history", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ term: history.keyword.term, country: history.keyword.country, language: history.keyword.language }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not clear history");
      setHistory(null);
      setAnalysis(null);
      setNotice(`Cleared history for "${body.term || history.keyword.term}".`);
      await loadHistory();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadStatus();
  }, []);

  const latest = history?.snapshots?.[0] || null;

  return (
    <div className="space-y-5">
      <PageHeader
        title="SERP Explorer"
        description="Research search result pages: ranking URLs, titles, positions, snapshot history, and changes over time. Data is clearly labelled live, imported, user-supplied, or historical."
      />

      <section className="grid gap-3 sm:grid-cols-3">
        <Card title="Live SERP provider">
          {status ? (
            status.externalProvider.configured ? (
              <div className="text-sm text-emerald-600 dark:text-emerald-400">
                <p>Configured. Live lookups create new snapshots.</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">{status.externalProvider.label}</p>
              </div>
            ) : (
              <div className="text-sm text-slate-500 dark:text-slate-400">
                <p>Not configured. Missing env vars:</p>
                <ul className="mt-1 list-disc pl-4 font-mono text-xs">
                  {status.externalProvider.missing.map((envVar) => (
                    <li key={envVar}>{envVar}</li>
                  ))}
                </ul>
                <p className="mt-2 text-xs">Tip: DataForSEO needs DATAFORSEO_LOGIN + DATAFORSEO_PASSWORD (or DATAFORSEO_API_KEY).</p>
              </div>
            )
          ) : (
            <Loading label="Checking…" />
          )}
        </Card>
        <Card title="Google Search Console">
          {status ? (
            status.googleSearchConsole.configured ? (
              <p className="text-sm text-sky-600 dark:text-sky-400">Configured. Only your verified properties.</p>
            ) : (
              <div className="text-sm text-slate-500 dark:text-slate-400">
                <p>Not configured. Missing env vars:</p>
                <ul className="mt-1 list-disc pl-4 font-mono text-xs">
                  {status.googleSearchConsole.missing.map((envVar) => (
                    <li key={envVar}>{envVar}</li>
                  ))}
                </ul>
              </div>
            )
          ) : (
            <Loading label="Checking…" />
          )}
        </Card>
        <Card title="Import & user URLs">
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Always available. Paste ranking URLs; rows are stored as user-supplied data and never presented as live SERP results.
          </p>
        </Card>
      </section>

      <form onSubmit={runLookup} className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-midnight-700 dark:bg-midnight-900 sm:grid-cols-[1fr_auto_auto]">
        <TextField label="Keyword" value={term} onChange={(event) => setTerm(event.target.value)} placeholder="e.g. best running shoes" />
        <SelectField label="Market" value={country} onChange={(event) => setCountry(event.target.value)} options={COUNTRY_OPTIONS} />
        <div className="flex items-end gap-3">
          <label className="flex items-center gap-2 pb-2 text-sm text-slate-600 dark:text-slate-300">
            <input type="checkbox" checked={force} onChange={(event) => setForce(event.target.checked)} className="h-4 w-4" />
            Force fresh (paid lookup)
          </label>
          <Button type="submit" disabled={loading}>Look up</Button>
        </div>
      </form>

      <form onSubmit={runImport} className="rounded-xl border border-slate-200 bg-white p-4 dark:border-midnight-700 dark:bg-midnight-900">
        <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Import ranking URLs (user-supplied data)</label>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          One per line. Optional position and title: <code className="font-mono">1. https://example.com/page | Example Title</code>. Max 50 rows per snapshot.
        </p>
        <textarea
          value={importText}
          onChange={(event) => setImportText(event.target.value)}
          rows={4}
          className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm dark:border-midnight-700 dark:bg-midnight-800"
          placeholder={"1. https://example.com/best-shoes | Best Running Shoes\n2. https://runnerworld.example.com/guide | Top Running Shoes"}
        />
        <div className="mt-3">
          <Button type="submit" disabled={loading || importText.trim().length === 0}>Store snapshot</Button>
        </div>
      </form>

      {loading ? <Loading label="Working…" /> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone={noticeTone}>{notice}</Alert> : null}

      {history ? (
        <Card title={`History for “${history.keyword.term}” (${history.snapshotCount} snapshot${history.snapshotCount === 1 ? "" : "s"})`}>
          {history.snapshotCount === 0 ? (
            <EmptyState title="No SERP data stored for this keyword.">Import ranking URLs or run a live lookup above.</EmptyState>
          ) : (
            <div className="space-y-4">
              {history.changes ? (
                <div className="rounded-lg border border-slate-200 p-3 text-sm dark:border-midnight-700">
                  <p className="font-medium">Changes between snapshots</p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {new Date(history.changes.from).toLocaleString()} → {new Date(history.changes.to).toLocaleString()}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2 text-xs">
                    <span className="rounded-full bg-emerald-100 px-2 py-1 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200">{history.changes.summary.added} added</span>
                    <span className="rounded-full bg-rose-100 px-2 py-1 text-rose-800 dark:bg-rose-900 dark:text-rose-200">{history.changes.summary.removed} removed</span>
                    <span className="rounded-full bg-amber-100 px-2 py-1 text-amber-800 dark:bg-amber-900 dark:text-amber-200">{history.changes.summary.moved} moved</span>
                  </div>
                  {history.changes.moved.length > 0 ? (
                    <ul className="mt-2 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                      {history.changes.moved.slice(0, 8).map((move) => (
                        <li key={move.url} className="truncate">
                          {move.domain}: #{move.from} → #{move.to} — {move.title}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}

              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold">Newest snapshot</h3>
                  <SourceChip source={latest.source} />
                  <span className="text-xs text-slate-500 dark:text-slate-400">{new Date(latest.capturedAt).toLocaleString()}</span>
                </div>
                <DataTable
                  columns={[
                    { header: "#", cell: (row) => row.rank },
                    { header: "Title", cell: (row) => row.title },
                    { header: "Domain", cell: (row) => row.domain },
                    { header: "URL", cell: (row) => <a href={row.url} target="_blank" rel="noreferrer" className="text-sky-600 underline dark:text-sky-400">{row.url}</a> },
                  ]}
                  rows={latest.results}
                  getRowKey={(row) => `${row.rank}-${row.url}`}
                />
              </div>

              {history.snapshots.length > 1 ? (
                <div>
                  <h3 className="text-sm font-semibold">Historical snapshots</h3>
                  <ul className="mt-2 space-y-2 text-sm text-slate-600 dark:text-slate-300">
                    {history.snapshots.slice(1).map((snapshot) => (
                      <li key={snapshot.capturedAt} className="flex flex-wrap items-center gap-2">
                        <span>{new Date(snapshot.capturedAt).toLocaleString()}</span>
                        <SourceChip source={snapshot.source} />
                        <span className="text-xs text-slate-500 dark:text-slate-400">{snapshot.results.length} results (historical cached data)</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <div className="flex flex-wrap gap-2">
                <Button onClick={runAnalysis} disabled={loading || history.snapshotCount === 0}>Analyze top-ranking pages</Button>
                <Button variant="secondary" onClick={clearHistory} disabled={loading}>Clear this keyword&apos;s history</Button>
              </div>
              {analysis?.analyzed ? (
                <div className="space-y-2">
                  {analysis.pages.map((page) => (
                    <div key={page.rank} className="rounded-lg border border-slate-200 p-3 text-sm dark:border-midnight-700">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold">#{page.rank}</span>
                        <span className="font-medium">{page.domain}</span>
                        {page.keywordInTitle ? <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200">keyword in title</span> : null}
                        {page.keywordInUrl ? <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs text-sky-800 dark:bg-sky-900 dark:text-sky-200">keyword in URL</span> : null}
                        <span className="text-xs text-slate-500 dark:text-slate-400">title {page.titleLength} chars</span>
                      </div>
                      <p className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">{page.title}</p>
                    </div>
                  ))}
                </div>
              ) : null}
              {analysis && !analysis.analyzed ? <Alert tone="info">{analysis.notice}</Alert> : null}
            </div>
          )}
        </Card>
      ) : (
        <EmptyState title="Enter a keyword to see SERP history.">
          Snapshots are stored per keyword and market; every import or live lookup adds a new snapshot so changes over time are tracked.
        </EmptyState>
      )}
    </div>
  );
}
