"use client";

import { useCallback, useEffect, useState } from "react";
import { MARKETS } from "@/lib/markets";
import { chunkTerms } from "@/lib/chunk";
import { Alert, Button, Loading, PageHeader, SelectField, TextField } from "@/components/ui";
import { DataTable } from "@/components/DataTable";

const marketOptions = MARKETS.map((market) => ({ value: market.code, label: market.label }));

const SOURCE_LABELS = {
  verified: "Verified",
  third_party: "Third-party",
  internal: "Internal",
  sample: "Sample",
};

function fmt(value) {
  return value === null || value === undefined ? "—" : String(value);
}

function metricSummary(row) {
  const rows = row.metrics || [];
  const pick = (kind, preferSource) => {
    const matching = rows.filter((metric) => metric.metricKind === kind);
    if (matching.length === 0) return null;
    const byPriority = (a, b) => {
      const pa = a.source === preferSource ? 0 : 1;
      const pb = b.source === preferSource ? 0 : 1;
      if (pa !== pb) return pa - pb;
      return new Date(b.capturedAt) - new Date(a.capturedAt);
    };
    return matching.sort(byPriority)[0];
  };
  const volume = pick("search_volume", "verified");
  const competition = pick("competition", "verified");
  const bidLow = pick("bid_low", "verified");
  const bidHigh = pick("bid_high", "verified");
  const interest = pick("interest_index", "third_party");
  const source = volume?.source || interest?.source || null;
  const updated = rows.length > 0 ? rows.map((metric) => metric.capturedAt).sort().reverse()[0] : null;
  return {
    volume: volume ? Number(volume.value) : null,
    competition: competition ? competition.textValue : null,
    bids: bidLow && bidHigh ? `${Number(bidLow.value)} – ${Number(bidHigh.value)}` : null,
    interest: interest ? Number(interest.value) : null,
    source,
    updated,
  };
}

export default function ExplorerPage() {
  const [term, setTerm] = useState("");
  const [country, setCountry] = useState("US");
  const [rows, setRows] = useState(null);
  const [selected, setSelected] = useState(() => new Set());
  const [filter, setFilter] = useState("");
  const [fetching, setFetching] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(() => {
    setError("");
    setSelected(new Set());
    return fetch("/api/keywords")
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load keywords");
        setRows(body.keywords);
      })
      .catch((err) => setError(err.message));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function toggle(id) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setSelected((current) => (current.size === rows.length ? new Set() : new Set(rows.map((row) => row.id))));
  }

  async function removeSelected() {
    if (selected.size === 0) return;
    setRemoving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/keywords", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: [...selected] }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not remove keywords");
      setMessage(`Removed ${body.removed} keyword${body.removed === 1 ? "" : "s"} and their stored history.`);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setRemoving(false);
    }
  }

  async function onSubmit(event) {
    event.preventDefault();
    setError("");
    setMessage("");
    const response = await fetch("/api/keywords", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ term, country }),
    });
    const body = await response.json();
    if (!response.ok) {
      setError(body.error || "Could not save keyword");
      return;
    }
    setTerm("");
    setMessage("Saved without search volume. Metrics appear after Fetch metrics.");
    await load();
  }

  async function fetchMetrics() {
    if (!rows || rows.length === 0) return;
    setFetching(true);
    setError("");
    setMessage("");
    try {
      const groups = new Map();
      for (const row of rows) {
        const key = `${row.country}|${row.language}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(row.term);
      }
      const outcomes = [];
      for (const [key, terms] of groups.entries()) {
        const [groupCountry, groupLanguage] = key.split("|");
        for (const chunk of chunkTerms(terms)) {
          const response = await fetch("/api/metrics", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ terms: chunk, country: groupCountry, language: groupLanguage }),
          });
          const body = await response.json();
          if (!response.ok) throw new Error(body.error || "Could not fetch metrics");
          outcomes.push(...body.providers.map((provider) => `${provider.id}: ${provider.status}${provider.error ? ` (${provider.error})` : ""}`));
        }
      }
      setMessage(`Metrics run finished — ${outcomes.join(" · ")}`);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setFetching(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Keyword Explorer"
        description="Store terms and fetch metrics from configured providers. Volume, CPC, and difficulty stay unavailable until a real source returns them."
      />
      <form onSubmit={onSubmit} className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:grid-cols-[1fr_160px_auto]">
        <TextField label="Keyword" value={term} onChange={(event) => setTerm(event.target.value)} required />
        <SelectField label="Market" value={country} onChange={(event) => setCountry(event.target.value)} options={marketOptions} />
        <Button type="submit" className="self-end">Save keyword</Button>
      </form>
      {rows && rows.length > 0 ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" onClick={fetchMetrics} disabled={fetching}>
            {fetching ? "Fetching metrics…" : "Fetch metrics for listed keywords"}
          </Button>
          <Button variant="secondary" onClick={removeSelected} disabled={removing || selected.size === 0}>
            {removing ? "Removing…" : `Remove ${selected.size || ""} selected`}
          </Button>
          <label className="text-sm">
            Filter
            <input
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder="Type to filter rows…"
              className="ml-2 w-44 rounded-md border border-slate-300 bg-transparent px-2 py-1.5 text-sm dark:border-slate-700"
            />
          </label>
          <p className="text-xs text-slate-500">
            Google Ads metrics require configured credentials (see Settings). Google Trends interest is a free fallback and is labelled as a third-party estimate.
          </p>
        </div>
      ) : null}
      {message ? <Alert tone="success">{message}</Alert> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {rows === null ? (
        <Loading label="Loading keywords…" />
      ) : (
        <DataTable
          filter={filter}
          columns={[
            {
              key: "select",
              label: "",
              render: (row) => (
                <input
                  type="checkbox"
                  aria-label={`Select ${row.term}`}
                  checked={selected.has(row.id)}
                  onChange={() => toggle(row.id)}
                  className="h-4 w-4"
                />
              ),
            },
            { key: "term", label: "Keyword", sortValue: (row) => row.term },
            { key: "country", label: "Market", sortValue: (row) => `${row.country} ${row.language}` },
            {
              key: "volume",
              label: "Avg monthly searches",
              sortValue: (row) => metricSummary(row).volume ?? (row.volumeEstimate?.state === "estimated" ? row.volumeEstimate.midpoint : -1),
              render: (row) => {
                const volume = metricSummary(row).volume;
                if (volume !== null && volume !== undefined) return fmt(volume);
                const estimate = row.volumeEstimate;
                return estimate?.state === "estimated" ? (
                  <span title={estimate.methodology} className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-900 dark:bg-amber-900 dark:text-amber-100">
                    est. {estimate.range.min.toLocaleString()}–{estimate.range.max.toLocaleString()}
                  </span>
                ) : (
                  <span className="text-slate-500">—</span>
                );
              },
            },
            {
              key: "competition",
              label: "Competition",
              sortValue: (row) => metricSummary(row).competition ?? "",
              render: (row) => {
                const competition = metricSummary(row).competition;
                return competition ? <span>{competition.toLowerCase()}</span> : <span className="text-slate-500">—</span>;
              },
            },
            { key: "bids", label: "Top-of-page bids", sortValue: (row) => metricSummary(row).bids ?? -1, render: (row) => fmt(metricSummary(row).bids) },
            {
              key: "interest",
              label: "Trends interest",
              sortValue: (row) => metricSummary(row).interest ?? -1,
              render: (row) => {
                const interest = metricSummary(row).interest;
                return interest === null ? <span className="text-slate-500">—</span> : <span>{interest} <span className="text-xs text-slate-500">(0-100)</span></span>;
              },
            },
            {
              key: "source",
              label: "Source",
              render: (row) => {
                const source = metricSummary(row).source;
                if (source) return <span className="rounded-full bg-slate-100 px-2 py-1 text-xs dark:bg-slate-800">{SOURCE_LABELS[source] || source}</span>;
                return row.volumeEstimate?.state === "estimated" ? (
                  <span className="rounded-full bg-amber-100 px-2 py-1 text-xs text-amber-900 dark:bg-amber-900 dark:text-amber-100" title={row.volumeEstimate.methodology}>
                    Estimated (Trends calibration, very low confidence)
                  </span>
                ) : (
                  <span className="text-slate-500">—</span>
                );
              },
            },
            {
              key: "updated",
              label: "Updated",
              sortValue: (row) => metricSummary(row).updated ?? "",
              render: (row) => {
                const updated = metricSummary(row).updated;
                return updated ? new Date(updated).toLocaleDateString() : <span className="text-slate-500">—</span>;
              },
            },
          ]}
          rows={rows}
          getRowKey={(row) => row.id}
          emptyMessage="No stored keywords."
        />
      )}
    </div>
  );
}
