"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { MARKETS } from "@/lib/markets";
import { LANGUAGES } from "@/lib/languages";
import {
  Alert,
  Button,
  Card,
  EmptyState,
  Loading,
  PageHeader,
  SelectField,
  StatCard,
  TextField,
} from "@/components/ui";
import { DataTable } from "@/components/DataTable";

const COUNTRY_OPTIONS = MARKETS.map((market) => ({ value: market.code, label: market.label }));
const LANGUAGE_OPTIONS = LANGUAGES.map((language) => ({ value: language.code, label: language.label }));

const MODE_OPTIONS = [
  { value: "free_ai", label: "Free AI Research" },
  { value: "google_data", label: "Google Data Research" },
];

const AI_SELECTOR_OPTIONS = [
  { value: "auto", label: "Automatic fallback" },
  { value: "local", label: "Ollama Local" },
  { value: "cloud", label: "Gemini Cloud" },
  { value: "manual:ollama", label: "Manual: Ollama Local" },
  { value: "manual:gemini", label: "Manual: Gemini Cloud" },
];

const INTENT_OPTIONS = [
  { value: "all", label: "All intents" },
  { value: "informational", label: "Informational" },
  { value: "navigational", label: "Navigational" },
  { value: "commercial", label: "Commercial investigation" },
  { value: "transactional", label: "Transactional" },
  { value: "unclassified", label: "No intent signals" },
];

const SEO_OPTIONS = [
  { value: "all", label: "All SEO difficulty" },
  { value: "very_easy", label: "Very Easy (0–20)" },
  { value: "easy", label: "Easy (21–40)" },
  { value: "medium", label: "Medium (41–60)" },
  { value: "hard", label: "Hard (61–80)" },
  { value: "very_hard", label: "Very Hard (81–100)" },
  { value: "not_analyzed", label: "Not analyzed" },
];

const TREND_OPTIONS = [
  { value: "all", label: "All trend directions" },
  { value: "rising", label: "Rising" },
  { value: "stable", label: "Stable" },
  { value: "falling", label: "Falling" },
  { value: "insufficient_data", label: "Insufficient data" },
];

const COMPETITION_OPTIONS = [
  { value: "all", label: "All Ads competition" },
  { value: "LOW", label: "Low" },
  { value: "MEDIUM", label: "Medium" },
  { value: "HIGH", label: "High" },
  { value: "unavailable", label: "Unavailable" },
];

const RESEARCH_FILTER_OPTIONS = [
  { value: "all", label: "All research modes" },
  { value: "free_ai", label: "Free AI Research" },
  { value: "google_data", label: "Google Data Research" },
];

const SORT_OPTIONS = [
  { value: "default", label: "Default order" },
  { value: "seo_asc", label: "Lowest SEO difficulty" },
  { value: "volume_desc", label: "Highest search volume" },
  { value: "cpc_desc", label: "Highest CPC" },
  { value: "trend_desc", label: "Highest trend growth" },
];

const MODE_LABELS = { free_ai: "Free AI Research", google_data: "Google Data Research" };
const INTENT_LABELS = {
  informational: "Informational",
  navigational: "Navigational",
  commercial: "Commercial",
  transactional: "Transactional",
  unclassified: "No intent signals",
};
const SEO_TONES = {
  very_easy: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  easy: "bg-lime-100 text-lime-800 dark:bg-lime-950 dark:text-lime-200",
  medium: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  hard: "bg-orange-100 text-orange-900 dark:bg-orange-950 dark:text-orange-200",
  very_hard: "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200",
  not_analyzed: "bg-slate-100 text-slate-600 dark:bg-midnight-800 dark:text-slate-300",
};
const STATE_TONES = {
  ok: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  cached: "bg-slate-100 text-slate-700 dark:bg-midnight-800 dark:text-slate-200",
  failed: "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200",
  not_configured: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  empty: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  not_requested: "bg-slate-100 text-slate-600 dark:bg-midnight-800 dark:text-slate-300",
  fallback: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  ai: "bg-electric-100 text-electric-800 dark:bg-electric-950 dark:text-electric-200",
};

function selectionToOptions(selection) {
  if (selection === "manual:ollama") return { aiMode: "manual", aiProvider: "ollama" };
  if (selection === "manual:gemini") return { aiMode: "manual", aiProvider: "gemini" };
  if (selection === "local" || selection === "cloud" || selection === "auto") {
    return { aiMode: selection, aiProvider: null };
  }
  return { aiMode: "auto", aiProvider: null };
}

function selectionFromPreference(preference) {
  if (!preference) return "auto";
  if (preference.mode === "manual") return `manual:${preference.provider || "ollama"}`;
  return ["auto", "local", "cloud"].includes(preference.mode) ? preference.mode : "auto";
}

function formatNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number.toLocaleString("en-US", { maximumFractionDigits: 0 }) : "—";
}

function formatDecimal(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(2) : "—";
}

function formatPct(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "—";
  return `${number > 0 ? "+" : ""}${number}%`;
}

function nullableCompare(first, second) {
  const left = first === null || first === undefined ? null : Number(first);
  const right = second === null || second === undefined ? null : Number(second);
  if (left === null && right === null) return 0;
  if (left === null) return 1;
  if (right === null) return -1;
  return left - right;
}

function StatusChip({ label, state }) {
  return (
    <span className={`rounded-full px-2 py-1 text-xs ${STATE_TONES[state] || STATE_TONES.not_requested}`}>
      {label}: {String(state || "unknown").replaceAll("_", " ")}
    </span>
  );
}

function TrendCell({ row }) {
  if (row.trendState !== "ok") {
    return <span className="text-xs text-slate-500 dark:text-slate-400">Insufficient data</span>;
  }
  const arrow = row.trendDirection === "rising" ? "↑" : row.trendDirection === "falling" ? "↓" : "→";
  return (
    <div className="text-xs">
      <p className="font-medium">
        {arrow} {row.trendDirection} · {row.trendChangePct === null ? "—" : formatPct(row.trendChangePct)}
      </p>
      <p className="text-slate-500 dark:text-slate-400">
        {row.trendSource === "google_ads" ? "Google Ads history" : "Google Trends (relative)"}
      </p>
    </div>
  );
}

export default function ResearchPage() {
  const [term, setTerm] = useState("");
  const [country, setCountry] = useState("US");
  const [language, setLanguage] = useState("en");
  const [mode, setMode] = useState("free_ai");
  const [aiSelection, setAiSelection] = useState("auto");
  const [force, setForce] = useState(false);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [filters, setFilters] = useState({
    seo: "all",
    intent: "all",
    trend: "all",
    competition: "all",
    mode: "all",
    text: "",
  });
  const [sort, setSort] = useState("default");

  useEffect(() => {
    fetch("/api/ai/settings", { cache: "no-store" })
      .then((response) => response.json())
      .then((body) => {
        if (body?.preference) setAiSelection(selectionFromPreference(body.preference));
      })
      .catch(() => {});
  }, []);

  const run = useCallback(async (event) => {
    event.preventDefault();
    setRunning(true);
    setError("");
    setMessage("");
    try {
      const { aiMode, aiProvider } = selectionToOptions(aiSelection);
      const response = await fetch("/api/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ term, country, language, mode, aiMode, aiProvider, force }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Hybrid research failed");
      setResult(body);
      setFilters({ seo: "all", intent: "all", trend: "all", competition: "all", mode: "all", text: "" });
      setSort("default");
      if (body.cached) setMessage("Served from the research cache. No new provider request was made.");
      else if (body.persistenceWarning) setMessage(body.persistenceWarning);
    } catch (err) {
      setError(err.message);
    } finally {
      setRunning(false);
    }
  }, [term, country, language, mode, aiSelection, force]);

  const rows = useMemo(() => result?.keywords || [], [result]);
  const visibleRows = useMemo(() => {
    const filtered = rows.filter((row) => {
      if (filters.seo !== "all" && row.seoDifficultyKey !== filters.seo) return false;
      if (filters.intent !== "all" && row.intent !== filters.intent) return false;
      if (filters.trend !== "all" && row.trendDirection !== filters.trend) return false;
      if (filters.competition !== "all" && (row.competition || "unavailable") !== filters.competition) return false;
      if (filters.mode !== "all" && row.researchMode !== filters.mode) return false;
      return true;
    });
    const sorted = [...filtered];
    if (sort === "seo_asc") sorted.sort((a, b) => nullableCompare(a.seoDifficulty, b.seoDifficulty));
    if (sort === "volume_desc") sorted.sort((a, b) => nullableCompare(b.searchVolume, a.searchVolume));
    if (sort === "cpc_desc") sorted.sort((a, b) => nullableCompare(b.cpc, a.cpc));
    if (sort === "trend_desc") sorted.sort((a, b) => nullableCompare(b.trendChangePct, a.trendChangePct));
    return sorted;
  }, [rows, filters, sort]);

  const columns = [
    {
      key: "keyword",
      label: "Keyword",
      filterValue: (row) => row.keyword,
      render: (row) => (
        <div>
          <p className="font-medium">{row.keyword}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {row.isSeed ? "Seed keyword" : row.suggestionType ? row.suggestionType.replaceAll("_", " ") : "suggestion"}
          </p>
        </div>
      ),
    },
    {
      key: "seoDifficulty",
      label: "SEO difficulty",
      sortValue: (row) => row.seoDifficulty,
      filterValue: (row) => `${row.seoDifficulty ?? ""} ${row.seoDifficultyLabel}`,
      render: (row) => (
        <div>
          <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${SEO_TONES[row.seoDifficultyKey] || SEO_TONES.not_analyzed}`}>
            {row.seoDifficulty === null || row.seoDifficulty === undefined ? "Not analyzed" : `${row.seoDifficulty} · ${row.seoDifficultyLabel}`}
          </span>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Confidence: {row.seoConfidence}</p>
        </div>
      ),
    },
    {
      key: "searchVolume",
      label: "Monthly searches",
      sortValue: (row) => row.searchVolume ?? (row.volumeEstimate?.midpoint ?? null),
      filterValue: (row) => `${row.searchVolume ?? ""} ${row.searchVolumeSource || ""}`,
      render: (row) => {
        if (row.searchVolume !== null && row.searchVolume !== undefined) {
          return (
            <div>
              <p className="font-medium tabular-nums">{formatNumber(row.searchVolume)}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">{row.searchVolumeSource}</p>
            </div>
          );
        }
        if (row.volumeEstimate?.state === "estimated") {
          return (
            <div>
              <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-200">
                Estimate {formatNumber(row.volumeEstimate.range.min)}–{formatNumber(row.volumeEstimate.range.max)}
              </span>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Trends calibration · very low confidence</p>
            </div>
          );
        }
        return <span className="text-xs text-slate-500 dark:text-slate-400">Unavailable</span>;
      },
    },
    {
      key: "competition",
      label: "Ads competition",
      sortValue: (row) => row.competitionIndex,
      filterValue: (row) => `${row.competition || ""} ${row.competitionIndex ?? ""}`,
      render: (row) => (
        <div>
          <p className="font-medium">{row.competition || "—"}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">Index: {row.competitionIndex ?? "—"}</p>
        </div>
      ),
    },
    {
      key: "cpc",
      label: "CPC / bid range",
      sortValue: (row) => row.cpc,
      filterValue: (row) => `${row.bidLow ?? ""} ${row.bidHigh ?? ""}`,
      render: (row) => (
        <div>
          <p className="font-medium tabular-nums">
            {row.bidLow === null && row.bidHigh === null
              ? "Unavailable"
              : `${formatDecimal(row.bidLow)}–${formatDecimal(row.bidHigh)}`}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">Top-of-page bid</p>
        </div>
      ),
    },
    {
      key: "intent",
      label: "Search intent",
      sortValue: (row) => row.intent,
      filterValue: (row) => `${row.intent} ${row.intentSource}`,
      render: (row) => (
        <div>
          <p className="font-medium">{INTENT_LABELS[row.intent] || row.intent}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">{row.intentSource === "ai" ? "AI classified" : "Internal rules"}</p>
        </div>
      ),
    },
    {
      key: "trend",
      label: "Trend direction",
      sortValue: (row) => row.trendChangePct,
      filterValue: (row) => `${row.trendDirection} ${row.trendSource || ""}`,
      render: (row) => <TrendCell row={row} />,
    },
    {
      key: "aiProvider",
      label: "AI provider",
      sortValue: (row) => row.aiProvider,
      filterValue: (row) => `${row.aiProvider} ${row.aiModel || ""}`,
      render: (row) => (
        <div>
          <p className="text-xs font-medium">{row.aiProvider === "internal_rules" ? "Internal rules" : row.aiProvider}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">{row.aiModel || "No model"}</p>
        </div>
      ),
    },
    {
      key: "dataSources",
      label: "Data sources",
      filterValue: (row) => (row.dataSources || []).join(" "),
      render: (row) => (
        <p className="max-w-[16rem] text-xs text-slate-500 dark:text-slate-400">{(row.dataSources || []).join(" · ")}</p>
      ),
    },
    {
      key: "mode",
      label: "Mode",
      sortValue: (row) => row.researchMode,
      filterValue: (row) => row.researchMode,
      render: (row) => <span className="text-xs">{MODE_LABELS[row.researchMode] || row.researchMode}</span>,
    },
  ];

  const aiProvider = result?.providers?.ai;
  const scored = rows.filter((row) => row.seoDifficulty !== null && row.seoDifficulty !== undefined).length;
  const verifiedVolumes = rows.filter((row) => row.searchVolumeVerified).length;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Hybrid research"
        title="AI keyword research"
        description="Two research modes, two AI providers. Free AI Research never calls a paid keyword-volume API; Google Data Research adds verified Google Ads metrics. Real data, estimates and AI suggestions are labelled separately."
      />

      <form onSubmit={run} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-midnight-700 dark:bg-midnight-900">
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1.4fr)_150px_150px_170px_190px_auto]">
          <TextField
            label="Seed keyword"
            value={term}
            onChange={(event) => setTerm(event.target.value)}
            placeholder="e.g. best running shoes"
            required
            minLength={2}
            maxLength={120}
            autoComplete="off"
          />
          <SelectField label="Country" value={country} onChange={(event) => setCountry(event.target.value)} options={COUNTRY_OPTIONS} />
          <SelectField label="Language" value={language} onChange={(event) => setLanguage(event.target.value)} options={LANGUAGE_OPTIONS} />
          <SelectField label="Research mode" value={mode} onChange={(event) => setMode(event.target.value)} options={MODE_OPTIONS} />
          <SelectField label="AI provider" value={aiSelection} onChange={(event) => setAiSelection(event.target.value)} options={AI_SELECTOR_OPTIONS} />
          <Button type="submit" className="self-end" disabled={running}>{running ? "Researching…" : "Run research"}</Button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
            <input type="checkbox" checked={force} onChange={(event) => setForce(event.target.checked)} className="h-4 w-4" />
            Force a fresh run (ignore the research cache)
          </label>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Google Ads metrics are only requested in Google Data Research mode. Provider settings live in <Link href="/settings" className="underline">Settings</Link>.
          </p>
        </div>
      </form>

      {running ? <Loading label="Generating suggestions and collecting Trends, SERP and Ads evidence…" /> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {message ? <Alert tone="success">{message}</Alert> : null}

      {result ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Keywords researched" value={rows.length} />
            <StatCard label="SEO difficulty scored" value={scored} />
            <StatCard label="Verified Google Ads volumes" value={verifiedVolumes} />
            <StatCard label="AI provider" value={aiProvider?.state === "ai" ? aiProvider.provider : "Internal rules"} />
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <StatusChip label="AI" state={aiProvider?.state} />
            <StatusChip label="SERP" state={result.providers?.serp?.state} />
            <StatusChip label="Trends" state={result.providers?.trends?.state} />
            <StatusChip label="Google Ads" state={result.providers?.googleAds?.state} />
            <span className="rounded-full bg-slate-100 px-2 py-1 text-slate-700 dark:bg-midnight-800 dark:text-slate-200">
              {result.modeLabel} · {result.country}/{result.language} · {new Date(result.generatedAt).toLocaleString()}
            </span>
          </div>

          {aiProvider?.state === "fallback" ? (
            <Alert tone="info">AI generation was unavailable, so suggestions came from the internal rules engine. No provider was silently used.</Alert>
          ) : aiProvider?.fallbackUsed ? (
            <Alert tone="info">Automatic fallback was used. {aiProvider.providerLabel} produced the result, and that provenance is recorded on every row.</Alert>
          ) : null}
          {result.warnings?.length ? <Alert tone="info">{result.warnings.join(" ")}</Alert> : null}

          <Card title="Filters and sorting" description="Every result keeps its own provenance, so filters never mix verified Ads data with estimates or AI suggestions.">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
              <SelectField label="SEO difficulty" value={filters.seo} onChange={(event) => setFilters((current) => ({ ...current, seo: event.target.value }))} options={SEO_OPTIONS} />
              <SelectField label="Search intent" value={filters.intent} onChange={(event) => setFilters((current) => ({ ...current, intent: event.target.value }))} options={INTENT_OPTIONS} />
              <SelectField label="Trend direction" value={filters.trend} onChange={(event) => setFilters((current) => ({ ...current, trend: event.target.value }))} options={TREND_OPTIONS} />
              <SelectField label="Ads competition" value={filters.competition} onChange={(event) => setFilters((current) => ({ ...current, competition: event.target.value }))} options={COMPETITION_OPTIONS} />
              <SelectField label="Research mode" value={filters.mode} onChange={(event) => setFilters((current) => ({ ...current, mode: event.target.value }))} options={RESEARCH_FILTER_OPTIONS} />
              <SelectField label="Sort by" value={sort} onChange={(event) => setSort(event.target.value)} options={SORT_OPTIONS} />
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <TextField label="Search results" value={filters.text} onChange={(event) => setFilters((current) => ({ ...current, text: event.target.value }))} placeholder="Filter by keyword, source, intent…" />
              <p className="pb-2 text-xs text-slate-500 dark:text-slate-400">{visibleRows.length} of {rows.length} rows match the filters.</p>
            </div>
          </Card>

          <Card title={`Keyword results for “${result.term}”`} description="SEO difficulty is an internal organic-search estimate. Google Ads competition and CPC are separate paid-search metrics.">
            <DataTable
              columns={columns}
              rows={visibleRows}
              filter={filters.text}
              getRowKey={(row) => row.keyword}
              emptyMessage="No research rows returned. Try a different mode or keyword."
            />
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Keyword clusters" description="AI clusters use the recorded AI provider; otherwise the transparent internal phrase clusterer is used.">
              {result.clusters?.length ? (
                <ul className="space-y-3">
                  {result.clusters.map((cluster) => (
                    <li key={`${cluster.name}-${cluster.keywords?.length}`} className="rounded-lg border border-slate-200 p-3 dark:border-midnight-700">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-medium">{cluster.name}</p>
                        <span className="text-xs text-slate-500 dark:text-slate-400">{cluster.source === "ai" ? "AI grouped" : "Internal rules"}</span>
                      </div>
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{(cluster.keywords || []).join(", ")}</p>
                    </li>
                  ))}
                </ul>
              ) : <EmptyState title="No clusters">Run research to group the keyword set.</EmptyState>}
            </Card>

            <Card title="Google Trends related queries" description="Relative interest only. Top scores are 0–100; rising scores are growth percentages.">
              {result.relatedQueries?.top?.length || result.relatedQueries?.rising?.length ? (
                <div className="space-y-3 text-sm">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Top</p>
                    <p className="mt-1 text-slate-700 dark:text-slate-200">
                      {(result.relatedQueries.top || []).slice(0, 10).map((item) => `${item.term}${item.score === null ? "" : ` (${item.score})`}`).join(" · ") || "—"}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Rising</p>
                    <p className="mt-1 text-slate-700 dark:text-slate-200">
                      {(result.relatedQueries.rising || []).slice(0, 10).map((item) => `${item.term}${item.score === null ? "" : ` (+${item.score}%)`}`).join(" · ") || "—"}
                    </p>
                  </div>
                </div>
              ) : <EmptyState title="No related-query data">Trends related queries were unavailable for this run.</EmptyState>}
            </Card>
          </div>

          {result.contentAnalysis ? (
            <Card title="AI content relevance read" description="Based only on the titles, URLs and snippets returned by the SERP provider.">
              <p className="text-sm text-slate-700 dark:text-slate-200">{result.contentAnalysis.summary}</p>
              {result.contentAnalysis.contentGaps?.length ? (
                <div className="mt-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Content gaps</p>
                  <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-600 dark:text-slate-300">
                    {result.contentAnalysis.contentGaps.map((gap) => <li key={gap}>{gap}</li>)}
                  </ul>
                </div>
              ) : null}
            </Card>
          ) : null}

          <Card title="Data provenance and notices">
            <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-600 dark:text-slate-300">
              {result.notices.map((notice) => <li key={notice}>{notice}</li>)}
            </ul>
            {result.runId ? <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">Saved research run: <span className="font-mono">{result.runId}</span></p> : null}
          </Card>
        </>
      ) : (
        <EmptyState title="Run your first hybrid research query">
          Choose Free AI Research for AI-assisted discovery without paid volume APIs, or Google Data Research to add verified Google Ads metrics. Missing values stay unavailable; nothing is invented.
        </EmptyState>
      )}
    </div>
  );
}
