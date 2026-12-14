"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Button, DataTable, Loading, PageHeader } from "@/components/ui";
import { chunkTerms } from "@/lib/chunk";

const INTENT_TONES = {
  transactional: "bg-electric-50 text-electric-800 dark:bg-electric-950 dark:text-electric-100",
  commercial: "bg-sky-50 text-sky-800 dark:bg-sky-950 dark:text-sky-100",
  informational: "bg-slate-100 text-slate-700 dark:bg-midnight-800 dark:text-slate-200",
  navigational: "bg-violet-50 text-violet-800 dark:bg-violet-950 dark:text-violet-100",
  unclassified: "bg-slate-50 text-slate-500 dark:bg-midnight-900 dark:text-slate-400",
};

const DIFFICULTY_TONE = (score) => (score === null ? "bg-slate-100 text-slate-600 dark:bg-midnight-800 dark:text-slate-300" : score >= 70 ? "bg-rose-50 text-rose-800 dark:bg-rose-950 dark:text-rose-200" : score >= 40 ? "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-100" : "bg-electric-50 text-electric-800 dark:bg-electric-950 dark:text-electric-100");

const OPPORTUNITY_TONE = (score) => (score === null ? "bg-slate-100 text-slate-600 dark:bg-midnight-800 dark:text-slate-300" : score >= 60 ? "bg-electric-50 text-electric-800 dark:bg-electric-950 dark:text-electric-100" : score >= 35 ? "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-100" : "bg-rose-50 text-rose-800 dark:bg-rose-950 dark:text-rose-200");

export default function DifficultyPage() {
  const [rows, setRows] = useState(null);
  const [results, setResults] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(() => {
    setError("");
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

  const grouped = useMemo(() => {
    if (!rows) return [];
    const groups = new Map();
    for (const row of rows) {
      const key = `${row.country}|${row.language}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row.term);
    }
    return [...groups.entries()];
  }, [rows]);

  async function analyze() {
    if (!rows || rows.length === 0) return;
    setAnalyzing(true);
    setError("");
    setMessage("");
    try {
      setResults([]);
      for (const [key, terms] of grouped) {
        const [country, language] = key.split("|");
        for (const chunk of chunkTerms(terms)) {
          const response = await fetch("/api/intelligence", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ terms: chunk, country, language }),
          });
          const body = await response.json();
          if (!response.ok) throw new Error(body.error || "Analysis failed");
          setResults((current) => [...(current || []), ...body.keywords]);
        }
      }
      setMessage("Analysis complete. Intent is internal; difficulty and opportunity use stored data only.");
    } catch (err) {
      setError(err.message);
    } finally {
      setAnalyzing(false);
    }
  }

  const byTerm = useMemo(() => {
    const map = new Map();
    for (const item of results || []) map.set(`${item.term}|${item.country}`, item);
    return map;
  }, [results]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Keyword Difficulty"
        description="Internal 0-100 difficulty model built on stored SERP composition, plus configurable opportunity scores from real metrics. Backlink metrics are never invented."
      />
      {rows && rows.length > 0 ? (
        <div className="flex items-end gap-3">
          <Button onClick={analyze} disabled={analyzing}>{analyzing ? "Analyzing…" : "Analyze keywords"}</Button>
          <p className="text-xs text-slate-500">Intent needs no external data. Difficulty needs at least 5 stored SERP results per keyword; opportunity needs real search-volume metrics.</p>
        </div>
      ) : null}
      {analyzing ? <Loading label="Classifying intent, scoring difficulty and opportunity…" /> : null}
      {message ? <Alert tone="success">{message}</Alert> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {rows === null ? (
        <Loading label="Loading keywords…" />
      ) : (
        <DataTable
          columns={[
            { key: "term", label: "Keyword" },
            { key: "country", label: "Market" },
            {
              key: "intent",
              label: "Intent",
              render: (row) => {
                const item = byTerm.get(`${row.term}|${row.country}`);
                const label = item ? item.intent.labelHuman : null;
                return label ? (
                  <span className={`rounded-full px-2 py-1 text-xs ${INTENT_TONES[item.intent.label]}`}>
                    {label}
                    {item.intent.confidence !== "none" ? ` · ${item.intent.confidence}` : ""}
                  </span>
                ) : (
                  <span className="text-slate-500">—</span>
                );
              },
            },
            {
              key: "difficulty",
              label: "Difficulty",
              render: (row) => {
                const item = byTerm.get(`${row.term}|${row.country}`);
                if (!item || item.difficulty.score === null) {
                  return (
                    <span className={`rounded-full px-2 py-1 text-xs ${DIFFICULTY_TONE(null)}`} title={item ? item.difficulty.message : "Run analysis first"}>
                      {item ? "Insufficient data" : "—"}
                    </span>
                  );
                }
                return (
                  <span className={`rounded-full px-2 py-1 text-xs ${DIFFICULTY_TONE(item.difficulty.score)}`} title={item.difficulty.note}>
                    {item.difficulty.score}/100{item.difficulty.state === "limited" ? " (SERP-only)" : ""}
                  </span>
                );
              },
            },
            {
              key: "thirdPartyDifficulty",
              label: "DataForSEO difficulty",
              render: (row) => {
                const item = byTerm.get(`${row.term}|${row.country}`);
                const thirdParty = item?.thirdPartyDifficulty;
                if (!thirdParty || !Number.isFinite(thirdParty.score)) {
                  return <span className="text-slate-500" title="Run metrics with DataForSEO configured to add this third-party metric.">—</span>;
                }
                return (
                  <span className={`rounded-full px-2 py-1 text-xs ${DIFFICULTY_TONE(thirdParty.score)}`} title={thirdParty.note}>
                    {thirdParty.score}/100 · third-party
                  </span>
                );
              },
            },
            {
              key: "opportunity",
              label: "Opportunity",
              render: (row) => {
                const item = byTerm.get(`${row.term}|${row.country}`);
                if (!item || item.opportunity.score === null) {
                  return (
                    <span className={`rounded-full px-2 py-1 text-xs ${OPPORTUNITY_TONE(null)}`} title={item ? item.opportunity.message : "Run analysis first"}>
                      {item ? "Needs volume data" : "—"}
                    </span>
                  );
                }
                return (
                  <span className={`rounded-full px-2 py-1 text-xs ${OPPORTUNITY_TONE(item.opportunity.score)}`} title={item.opportunity.explanations.join(" ")}>
                    {item.opportunity.score}/100
                  </span>
                );
              },
            },
            {
              key: "longtail",
              label: "Long-tail",
              render: (row) => {
                const item = byTerm.get(`${row.term}|${row.country}`);
                if (!item) return <span className="text-slate-500">—</span>;
                return item.longtail.isLongtail ? (
                  <span className="rounded-full bg-electric-50 px-2 py-1 text-xs text-electric-800 dark:bg-electric-950 dark:text-electric-100" title={`Specificity ${item.longtail.specificity}/100`}>
                    Yes ({item.longtail.specificity})
                  </span>
                ) : (
                  <span className="text-slate-500">No</span>
                );
              },
            },
          ]}
          rows={rows}
          getRowKey={(row) => row.id}
          emptyMessage="No stored keywords. Save or discover keywords first."
        />
      )}
    </div>
  );
}
