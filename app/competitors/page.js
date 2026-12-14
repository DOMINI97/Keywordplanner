"use client";

import { useEffect, useState } from "react";
import { Alert, Button, Card, EmptyState, Loading, PageHeader, DataTable, TextField } from "@/components/ui";

export default function CompetitorsPage() {
  const [domains, setDomains] = useState(null);
  const [gscStatus, setGscStatus] = useState(null);
  const [gscRows, setGscRows] = useState(null);
  const [positionTerm, setPositionTerm] = useState("");
  const [positionSeries, setPositionSeries] = useState(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function loadDomains() {
    try {
      const response = await fetch("/api/competitors");
      const body = await response.json();
      setDomains(response.ok ? body : { domains: [], notice: body.error });
    } catch {
      setDomains({ domains: [], notice: "Could not load domain comparison." });
    }
  }

  async function loadGscStatus() {
    try {
      const response = await fetch("/api/serp/status");
      const body = await response.json();
      setGscStatus(body.googleSearchConsole);
    } catch {
      setGscStatus(null);
    }
  }

  async function discoverKeywords() {
    setLoading(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/competitors/gsc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "discover" }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Discovery failed");
      setGscRows(body.rows);
      setNotice(body.notice || "");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function loadPositionHistory(event) {
    event.preventDefault();
    if (positionTerm.trim().length < 2) return;
    setLoading(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/competitors/gsc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "positions", term: positionTerm }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Position history failed");
      setPositionSeries(body.configured ? body : { configured: true, series: [], notice: body.notice });
      setNotice(body.notice || "");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDomains();
    loadGscStatus();
  }, []);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Competitor Research"
        description="Compare domains appearing across your stored SERP snapshots and discover keywords through Google Search Console for properties you verify."
      />

      <Card title="Domain comparison (from stored SERP data)">
        {domains === null ? (
          <Loading label="Aggregating domains…" />
        ) : domains.domains.length === 0 ? (
          <EmptyState title="No SERP data yet.">Import ranking URLs in the SERP Explorer to build the domain comparison.</EmptyState>
        ) : (
          <>
            <Alert tone="info">{domains.notice}</Alert>
            <div className="mt-3">
              <DataTable
                columns={[
                  { header: "Domain", cell: (row) => row.domain },
                  { header: "Appearances", cell: (row) => row.appearances },
                  { header: "Avg rank", cell: (row) => row.avgRank.toFixed(1) },
                  { header: "Best rank", cell: (row) => `#${row.bestRank}` },
                  { header: "Keywords", cell: (row) => row.keywordCount },
                  { header: "Sample terms", cell: (row) => row.keywords.join(", ") },
                ]}
                rows={domains.domains}
                getRowKey={(row) => row.domain}
              />
            </div>
          </>
        )}
      </Card>

      <Card title="Competitor keyword discovery (Google Search Console)">
        {gscStatus === null ? (
          <Loading label="Checking Search Console…" />
        ) : gscStatus.configured ? (
          <div className="space-y-3">
            <Button onClick={discoverKeywords} disabled={loading}>Discover queries (last 28 days)</Button>
            {gscRows !== null && gscRows.length === 0 ? <EmptyState>No query data returned for the authorized property.</EmptyState> : null}
            {gscRows !== null && gscRows.length > 0 ? (
              <DataTable
                columns={[
                  { header: "Query", cell: (row) => row.term },
                  { header: "Impressions", cell: (row) => row.impressions },
                  { header: "Clicks", cell: (row) => row.clicks },
                  { header: "Avg position", cell: (row) => (row.position === null ? "—" : row.position.toFixed(1)) },
                  { header: "CTR", cell: (row) => (row.ctr === null ? "—" : `${(row.ctr * 100).toFixed(2)}%`) },
                ]}
                rows={gscRows}
                getRowKey={(row) => row.term}
              />
            ) : null}
          </div>
        ) : (
          <div className="text-sm text-slate-500 dark:text-slate-400">
            <p>Not configured. Keyword discovery requires a verified Search Console property. Missing env vars:</p>
            <ul className="mt-1 list-disc pl-4 font-mono text-xs">
              {gscStatus.missing.map((envVar) => (
                <li key={envVar}>{envVar}</li>
              ))}
            </ul>
          </div>
        )}
      </Card>

      <Card title="SERP position history over time (Search Console)">
        <form onSubmit={loadPositionHistory} className="grid gap-3 sm:grid-cols-[1fr_auto]">
          <TextField label="Keyword" value={positionTerm} onChange={(event) => setPositionTerm(event.target.value)} placeholder="A query ranking for your verified property" />
          <Button type="submit" className="self-end" disabled={loading}>Load history</Button>
        </form>
        {positionSeries?.configured && positionSeries.series?.length > 0 ? (
          <div className="mt-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">Daily average position for “{positionSeries.term}”. Gaps mean Google did not report enough impressions that day.</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {positionSeries.series.slice(0, 90).map((point) => (
                <span
                  key={point.date}
                  className="rounded-md bg-slate-50 px-2 py-1 text-xs dark:bg-midnight-800"
                  title={`${point.date}: position ${point.position}`}
                >
                  {point.date.slice(5)}: {point.position.toFixed(1)}
                </span>
              ))}
            </div>
          </div>
        ) : null}
      </Card>

      {loading ? <Loading label="Working…" /> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="info">{notice}</Alert> : null}
    </div>
  );
}
