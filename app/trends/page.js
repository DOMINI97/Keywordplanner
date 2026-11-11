"use client";

import { useState } from "react";
import {
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Alert, Button, Card, EmptyState, Loading, PageHeader, SelectField, TextField, DataTable } from "@/components/ui";
import { MARKETS } from "@/lib/markets";

const COUNTRY_OPTIONS = MARKETS.map((market) => ({ value: market.code, label: market.label }));

const SOURCE_CONFIG = {
  google_trends: { title: "Google Trends interest (relative 0–100, not search volume)", color: "#0ea5e9", max: 100 },
  google_ads: { title: "Monthly search volume history (Google Ads, verified)", color: "#22c55e" },
  gsc: { title: "Search Console average position (your property, lower is better)", color: "#a855f7" },
};

function shortPeriod(period, source) {
  const date = new Date(period);
  if (Number.isNaN(date.getTime())) return period;
  if (source === "google_ads") return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
  return `${String(date.getUTCDate()).padStart(2, "0")}/${date.getUTCMonth() + 1}`;
}

function TrendChart({ source, points }) {
  const config = SOURCE_CONFIG[source] || { title: source, color: "#64748b" };
  const data = points.map((point) => ({ label: shortPeriod(point.period, source), value: point.value }));
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-2 flex items-center gap-2">
        <span className="h-2.5 w-2.5 rounded-full" style={{ background: config.color }} />
        <h3 className="text-sm font-semibold">{config.title}</h3>
      </div>
      <div className="h-48">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 5, right: 10, bottom: 0, left: 0 }}>
            <XAxis dataKey="label" tick={{ fontSize: 10 }} interval="preserveStartEnd" minTickGap={40} />
            <YAxis tick={{ fontSize: 10 }} domain={config.max ? [0, config.max] : ["auto", "auto"]} width={36} />
            <Tooltip
              contentStyle={{ fontSize: 12 }}
              labelFormatter={(label) => `Period: ${label}`}
              formatter={(value) => [value, config.title.split(" (")[0]]}
            />
            <Line type="monotone" dataKey="value" stroke={config.color} dot={false} strokeWidth={2} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{points.length} data point(s), oldest → newest.</p>
    </div>
  );
}

export default function TrendsPage() {
  const [term, setTerm] = useState("");
  const [country, setCountry] = useState("US");
  const [result, setResult] = useState(null);
  const [compare, setCompare] = useState(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function loadTrends(event) {
    event?.preventDefault();
    setLoading(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/trends?term=${encodeURIComponent(term.trim())}&country=${country}`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Trends lookup failed");
      setResult(body);
      setNotice(body.notice);
      const compareResponse = await fetch(`/api/database/compare?compare=${encodeURIComponent(term.trim())}`);
      if (compareResponse.ok) {
        setCompare(await compareResponse.json());
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function refreshTrends() {
    setLoading(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/trends", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ term, country }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Refresh failed");
      setNotice(body.notice || body.defaultNotice);
      await loadTrends();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  const sources = result?.series ? Object.keys(result.series) : [];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Search Trends"
        description="Relative popularity over time from Google Trends, monthly volume history from Google Ads, and position history from Search Console. Trends interest is never presented as search volume."
      />

      <form onSubmit={loadTrends} className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:grid-cols-[1fr_auto_auto]">
        <TextField label="Keyword" value={term} onChange={(event) => setTerm(event.target.value)} placeholder="e.g. best running shoes" />
        <SelectField label="Market" value={country} onChange={(event) => setCountry(event.target.value)} options={COUNTRY_OPTIONS} />
        <Button type="submit" className="self-end" disabled={loading || term.trim().length < 2}>Load trends</Button>
      </form>

      {loading ? <Loading label="Loading…" /> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="info">{notice}</Alert> : null}

      {result && !result.found ? (
        <EmptyState title="Keyword not stored yet.">
          {result.notice}
        </EmptyState>
      ) : null}

      {result?.found ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">{result.term} ({result.country}/{result.language})</h2>
            <Button onClick={refreshTrends} disabled={loading}>Refresh Trends interest</Button>
          </div>
          {sources.length === 0 ? (
            <EmptyState title="No trend data yet.">Refresh Trends interest or fetch Google Ads metrics to build a series.</EmptyState>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {sources.map((source) => (
                <TrendChart key={source} source={source} points={result.series[source]} />
              ))}
            </div>
          )}
        </div>
      ) : null}

      {compare && compare.markets.length > 1 ? (
        <Card title={`Country comparison: ${compare.term}`}>
          <DataTable
            columns={[
              { header: "Market", cell: (row) => `${row.country}/${row.language}` },
              { header: "Volume", cell: (row) => row.searchVolume ?? "—" },
              { header: "Interest", cell: (row) => row.interestIndex ?? "—" },
              { header: "Trend points", cell: (row) => row.trendPoints ?? 0 },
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
