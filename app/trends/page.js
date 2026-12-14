"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Icon } from "@/components/Icon";
import { Alert, Button, Card, EmptyState, Loading, PageHeader, Pagination, SelectField, TextField, DataTable } from "@/components/ui";
import { LANGUAGES } from "@/lib/languages";
import { TRENDS_MARKETS, TRENDS_TIMEFRAMES } from "@/lib/trendsMarkets";

const COUNTRY_OPTIONS = TRENDS_MARKETS.map((market) => ({ value: market.code, label: market.label }));
const LANGUAGE_OPTIONS = LANGUAGES.map((language) => ({ value: language.code, label: language.label }));
const TIMEFRAME_OPTIONS = TRENDS_TIMEFRAMES.map((timeframe) => ({ value: timeframe.value, label: timeframe.label }));
const PALETTE = ["#0ea5e9", "#22c55e", "#a855f7", "#f97316", "#ef4444"];
// Recharts defaults to white-on-white in dark mode; use a theme-neutral tooltip.
const TOOLTIP_STYLE = { fontSize: 12, background: "#0f172a", border: "1px solid #334155", borderRadius: 8 };
const TOOLTIP_LABEL_STYLE = { color: "#94a3b8" };
const TOOLTIP_ITEM_STYLE = { color: "#e2e8f0" };

const SOURCE_CONFIG = {
  google_trends: { title: "Google Trends interest (relative 0–100, not search volume)", color: "#0ea5e9", max: 100 },
  google_ads: { title: "Monthly search volume history (Google Ads, verified)", color: "#22c55e" },
  gsc: { title: "Search Console average position (your property, lower is better)", color: "#a855f7" },
};

function shortDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return `${String(date.getUTCDate()).padStart(2, "0")}/${date.getUTCMonth() + 1}/${String(date.getUTCFullYear()).slice(2)}`;
}

function mergeSeries(series) {
  const byDate = new Map();
  for (const [keyword, points] of Object.entries(series || {})) {
    for (const point of points || []) {
      const key = point.date;
      if (!byDate.has(key)) byDate.set(key, { date: key, label: shortDate(key) });
      byDate.get(key)[keyword] = point.value;
    }
  }
  return [...byDate.values()].sort((a, b) => new Date(a.date) - new Date(b.date));
}

function InterestChart({ series, source, collectedAt, cached, timeframe }) {
  const keywords = Object.keys(series || {});
  const data = mergeSeries(series);
  if (!data.length) {
    return <EmptyState title="No interest data returned.">Google Trends returned no timeline for this keyword and range. Try a broader range.</EmptyState>;
  }
  return (
    <Card title="Interest over time" description="Relative index 0–100 within this request — not search volume.">
      <div className="mb-2 flex flex-wrap items-center gap-3">
        {keywords.map((keyword, index) => (
          <span key={keyword} className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: PALETTE[index % PALETTE.length] }} />
            {keyword}
          </span>
        ))}
      </div>
      <div className="h-64">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 5, right: 10, bottom: 0, left: 0 }}>
            <XAxis dataKey="label" tick={{ fontSize: 10 }} interval="preserveStartEnd" minTickGap={40} />
            <YAxis tick={{ fontSize: 10 }} domain={[0, 100]} width={36} />
            <Tooltip
              contentStyle={TOOLTIP_STYLE}
              labelStyle={TOOLTIP_LABEL_STYLE}
              itemStyle={TOOLTIP_ITEM_STYLE}
              labelFormatter={(label) => `Date: ${label}`}
            />
            {keywords.map((keyword, index) => (
              <Line
                key={keyword}
                type="monotone"
                dataKey={keyword}
                stroke={PALETTE[index % PALETTE.length]}
                dot={false}
                strokeWidth={2}
                connectNulls
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
        Range: {timeframe || "as requested"} · Source: {source || "Google Trends"} · Collected {collectedAt ? new Date(collectedAt).toLocaleString() : "just now"}
        {cached ? " · served from the Trends service cache" : ""}
      </p>
    </Card>
  );
}

function TrendChart({ source, points }) {
  const config = SOURCE_CONFIG[source] || { title: source, color: "#64748b" };
  const data = points.map((point) => ({ label: shortDate(point.period), value: point.value }));
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-midnight-700 dark:bg-midnight-900">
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
              contentStyle={TOOLTIP_STYLE}
              labelStyle={TOOLTIP_LABEL_STYLE}
              itemStyle={TOOLTIP_ITEM_STYLE}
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

function RelatedTable({ title, rows, emptyMessage, labelHeader = "Query" }) {
  return (
    <Card title={title}>
      <DataTable
        columns={[
          { header: labelHeader, cell: (row) => row.label },
          { header: "Score / growth", cell: (row) => (row.score === null || row.score === undefined ? "—" : row.score) },
          { header: "Type", cell: (row) => row.type },
        ]}
        rows={rows || []}
        emptyMessage={emptyMessage}
        getRowKey={(row, index) => `${row.type}-${row.topicId || row.label}-${index}`}
      />
    </Card>
  );
}

function Tabs({ tabs, active, onChange }) {
  return (
    <div
      role="tablist"
      aria-label="Trends result sections"
      className="flex w-full flex-wrap gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-midnight-700 dark:bg-midnight-800/60 sm:w-auto"
    >
      {tabs.map((tab) => {
        const selected = active === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(tab.id)}
            className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors sm:flex-none ${
              selected
                ? "bg-white text-electric-700 shadow-sm dark:bg-midnight-900 dark:text-electric-300"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
            }`}
          >
            {tab.label}
            {tab.count > 0 ? (
              <span className="rounded-full bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-midnight-700 dark:text-slate-300">
                {tab.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

function StatusBadge({ health }) {
  if (!health) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-2.5 py-1 text-xs text-slate-500 dark:border-midnight-700 dark:text-slate-400">
        <span className="h-1.5 w-1.5 rounded-full bg-slate-400" />
        Checking data source…
      </span>
    );
  }
  const online = health.ok;
  return (
    <span
      className={`inline-flex max-w-full items-center gap-1.5 truncate rounded-full border px-2.5 py-1 text-xs ${
        online
          ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
          : "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300"
      }`}
      title={health.experimental ? "Unofficial scraper — can be rate-limited by Google." : "Documented commercial Google Trends API."}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${online ? "bg-emerald-500" : "bg-amber-500"}`} />
      {online ? health.source || health.provider || "Trends service online" : "Trends service offline"}
    </span>
  );
}

function MetaChip({ icon, children }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-600 dark:bg-midnight-800 dark:text-slate-300">
      <Icon name={icon} className="text-[10px] text-slate-400" />
      {children}
    </span>
  );
}

function Onboarding() {
  const steps = [
    {
      icon: "magnifying-glass",
      title: "Enter a keyword",
      body: "Type one term, or compare up to five related terms side by side.",
    },
    {
      icon: "earth-americas",
      title: "Pick a market",
      body: "Choose the country, language and date range you actually care about.",
    },
    {
      icon: "chart-line",
      title: "Read the results",
      body: "See interest, regions, related queries and topics in one place, then export.",
    },
  ];
  return (
    <section className="rounded-2xl border border-dashed border-slate-300 bg-white/60 p-5 dark:border-midnight-700 dark:bg-midnight-900/40 sm:p-6">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-electric-50 text-electric-600 dark:bg-electric-950 dark:text-electric-300">
          <Icon name="compass" />
        </span>
        <div>
          <h2 className="text-base font-semibold">New here? It takes three steps.</h2>
          <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">
            Nothing is invented: empty results stay empty, and every number is labelled with its source.
          </p>
        </div>
      </div>
      <ol className="mt-5 grid gap-3 sm:grid-cols-3">
        {steps.map((step, index) => (
          <li key={step.title} className="rounded-xl border border-slate-200 bg-white p-4 dark:border-midnight-700 dark:bg-midnight-900">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-900 text-[11px] font-semibold text-white dark:bg-electric-500">
                {index + 1}
              </span>
              <Icon name={step.icon} className="text-sm text-electric-600 dark:text-electric-300" />
            </div>
            <p className="mt-2 text-sm font-medium">{step.title}</p>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">{step.body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

export default function TrendsPage() {
  const [term, setTerm] = useState("");
  const [compareTerms, setCompareTerms] = useState("");
  const [compareOpen, setCompareOpen] = useState(false);
  const [country, setCountry] = useState("US");
  const [language, setLanguage] = useState("en");
  const [timeframe, setTimeframe] = useState("today 12-m");

  const [legacyResult, setLegacyResult] = useState(null);
  const [legacyCompare, setLegacyCompare] = useState(null);

  const [interest, setInterest] = useState(null);
  const [regions, setRegions] = useState(null);
  const [queries, setQueries] = useState(null);
  const [topics, setTopics] = useState(null);
  const [suggestions, setSuggestions] = useState(null);
  const [trending, setTrending] = useState(null);

  const [history, setHistory] = useState({ collections: [], pagination: { total: 0, limit: 10, offset: 0 } });
  const [historyPage, setHistoryPage] = useState(0);
  const [health, setHealth] = useState(null);
  const [activeTab, setActiveTab] = useState("overview");

  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingStep, setLoadingStep] = useState("");
  const [stored, setStored] = useState(null);

  const loadHistory = useCallback(async (page = 0) => {
    try {
      const response = await fetch(`/api/trends/history?limit=10&offset=${page * 10}`);
      if (!response.ok) return;
      const body = await response.json();
      setHistory(body);
      setHistoryPage(page);
    } catch {
      // History is supplementary; the dashboard still works without it.
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch("/api/trends/health");
        if (response.ok && !cancelled) setHealth(await response.json());
      } catch {
        if (!cancelled) setHealth({ ok: false, configured: false, notice: "Trends service health check failed." });
      }
    })();
    loadHistory(0);
    return () => {
      cancelled = true;
    };
  }, [loadHistory]);

  function keywordsFromForm() {
    return [...term.split(","), ...(compareOpen ? compareTerms.split(",") : [])]
      .map((value) => value.trim())
      .filter(Boolean);
  }

  function toggleCompare() {
    if (compareOpen) setCompareTerms("");
    setCompareOpen((value) => !value);
  }

  async function postTrends(path, body) {
    const response = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw new Error(payload?.error || "Trends lookup failed.");
    return payload;
  }

  async function collect(event) {
    event?.preventDefault();
    const keywords = keywordsFromForm();
    if (!keywords.length) return;
    if (keywords.length > 5) {
      setError("Compare at most 5 keywords at once.");
      return;
    }
    setLoading(true);
    setError("");
    setNotice("");
    setStored(null);
    setRegions(null);
    setQueries(null);
    setTopics(null);
    setSuggestions(null);
    try {
      setLoadingStep("Collecting interest over time…");
      const body = { keywords, country, language, timeframe };
      const interestPayload = await postTrends(
        keywords.length > 1 ? "/api/trends/compare" : "/api/trends/interest",
        body,
      );
      setInterest(interestPayload);
      setNotice(interestPayload.defaultNotice || interestPayload.notice || "");

      setLoadingStep("Collecting regional interest…");
      setRegions(await postTrends("/api/trends/regions", body));

      setLoadingStep("Collecting related queries…");
      setQueries(await postTrends("/api/trends/related-queries", body));

      setLoadingStep("Collecting related topics…");
      setTopics(await postTrends("/api/trends/related-topics", body));

      setLoadingStep("Collecting suggestions…");
      setSuggestions(await postTrends("/api/trends/suggestions", { keyword: keywords[0], country, language }));

      setLoadingStep("Refreshing history…");
      await loadHistory(0);
      setActiveTab("overview");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
      setLoadingStep("");
    }
  }

  async function loadStored(event) {
    event?.preventDefault();
    const keyword = term.trim();
    if (!keyword || keyword.includes(",")) {
      setError("Enter a single keyword to load stored history.");
      return;
    }
    setLoading(true);
    setLoadingStep("Loading stored data…");
    setError("");
    setNotice("");
    try {
      const response = await fetch(
        `/api/trends/history?term=${encodeURIComponent(keyword)}&country=${country}&language=${language}`,
      );
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not load stored Trends data.");
      setStored(body);
      setInterest(null);
      setRegions(null);
      setQueries(null);
      setTopics(null);
      setSuggestions(null);
      setNotice(body.notice);
      setActiveTab("overview");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
      setLoadingStep("");
    }
  }

  async function collectTrending() {
    setLoading(true);
    setLoadingStep("Collecting trending searches…");
    setError("");
    try {
      const response = await fetch(`/api/trends/trending?country=${country}&language=${language}`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Trending searches are unavailable.");
      setTrending(body);
      setActiveTab("ideas");
    } catch (err) {
      setTrending({ error: err.message });
      setActiveTab("ideas");
    } finally {
      setLoading(false);
      setLoadingStep("");
    }
  }

  async function loadLegacy(event) {
    event?.preventDefault();
    setLoading(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/trends?term=${encodeURIComponent(term.trim())}&country=${country}&language=${language}`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Trends lookup failed");
      setLegacyResult(body);
      setNotice(body.notice);
      const compareResponse = await fetch(`/api/database/compare?compare=${encodeURIComponent(term.trim())}`);
      if (compareResponse.ok) setLegacyCompare(await compareResponse.json());
      setActiveTab("history");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  const primary = term.split(",")[0]?.trim() || "";
  const relatedQueries = queries?.data?.related?.[primary] || {};
  const relatedTopics = topics?.data?.related?.[primary] || {};
  const regionRows = regions?.data?.regions || stored?.regions || [];
  const seriesForChart = interest?.data?.series || (stored?.found ? { [stored.term]: stored.series } : {});
  const storedQueryRows = (stored?.relatedQueries || []).map((row) => ({ label: row.query, type: row.queryType, score: row.score }));
  const storedTopicRows = (stored?.relatedTopics || []).map((row) => ({ label: row.topic, type: row.topicType, score: row.score }));
  const legacySources = legacyResult?.series ? Object.keys(legacyResult.series) : [];
  const exportBase = `/api/trends/export?term=${encodeURIComponent(stored?.term || primary)}&country=${country}&language=${language}`;

  const hasChart = Object.keys(seriesForChart).length > 0;
  const topQueryRows = queries ? relatedQueries.top : storedQueryRows.filter((row) => row.type === "TOP");
  const risingQueryRows = queries ? relatedQueries.rising : storedQueryRows.filter((row) => row.type === "RISING");
  const topTopicRows = topics ? relatedTopics.top : storedTopicRows.filter((row) => row.type === "TOP");
  const risingTopicRows = topics ? relatedTopics.rising : storedTopicRows.filter((row) => row.type === "RISING");
  const suggestionRows = suggestions?.data?.suggestions || [];
  const trendingRows = trending?.data?.trending || [];
  const hasRelated = Boolean(queries || topics || storedQueryRows.length || storedTopicRows.length);
  const hasIdeas = Boolean(suggestions || trending);

  const hasResults = Boolean(
    hasChart ||
      regionRows.length ||
      hasRelated ||
      hasIdeas ||
      legacyResult?.found ||
      stored,
  );

  const tabs = [
    { id: "overview", label: "Overview" },
    { id: "regions", label: "Regions", count: regionRows.length },
    { id: "related", label: "Related", count: (topQueryRows?.length || 0) + (risingQueryRows?.length || 0) },
    { id: "ideas", label: "Ideas", count: suggestionRows.length + trendingRows.length },
    { id: "history", label: "History", count: history.pagination?.total || 0 },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Research"
        title="Google Trends research"
        description="See how interest in a keyword changes over time, where it is popular, and what people search next. Values are relative indices (0–100) — never search volume."
        actions={<StatusBadge health={health} />}
      />

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-200/40 dark:border-midnight-700 dark:bg-midnight-900 dark:shadow-none sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-electric-600 dark:text-electric-300">Step 1 · Search</p>
            <h2 className="mt-1 text-lg font-semibold">What do you want to research?</h2>
          </div>
          <button
            type="button"
            onClick={toggleCompare}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:border-electric-400 hover:text-electric-600 dark:border-midnight-700 dark:text-slate-300 dark:hover:text-electric-300"
          >
            <Icon name={compareOpen ? "minus" : "plus"} className="text-[10px]" />
            {compareOpen ? "Remove comparison" : "Compare keywords"}
          </button>
        </div>

        <form onSubmit={collect} className="mt-4 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2 lg:col-span-2">
              <TextField
                label="Keyword"
                aria-label="Keyword"
                value={term}
                onChange={(event) => setTerm(event.target.value)}
                placeholder="e.g. best running shoes"
              />
            </div>
            <SelectField label="Country" aria-label="Country" value={country} onChange={(event) => setCountry(event.target.value)} options={COUNTRY_OPTIONS} />
            <SelectField label="Date range" aria-label="Date range" value={timeframe} onChange={(event) => setTimeframe(event.target.value)} options={TIMEFRAME_OPTIONS} />
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <SelectField label="Language" aria-label="Language" value={language} onChange={(event) => setLanguage(event.target.value)} options={LANGUAGE_OPTIONS} />
            {compareOpen ? (
              <div className="sm:col-span-2 lg:col-span-3">
                <TextField
                  label="Compare with (up to 4 more)"
                  aria-label="Compare keywords"
                  value={compareTerms}
                  onChange={(event) => setCompareTerms(event.target.value)}
                  placeholder="comma separated, e.g. trail running shoes, hiking boots"
                />
              </div>
            ) : (
              <div className="hidden sm:col-span-2 sm:block lg:col-span-3" />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4 dark:border-midnight-800">
            <Button type="submit" disabled={loading || term.trim().length < 2}>
              <Icon name="magnifying-glass" className="mr-1.5 text-xs" />
              {loading ? "Collecting…" : "Research keyword"}
            </Button>
            <Button variant="secondary" onClick={loadStored} disabled={loading || term.trim().length < 2}>
              <Icon name="clock-rotate-left" className="mr-1.5 text-xs" />
              Load saved data
            </Button>
            <Button variant="secondary" onClick={collectTrending} disabled={loading}>
              <Icon name="fire" className="mr-1.5 text-xs" />
              Trending now
            </Button>
            <p className="text-xs text-slate-500 dark:text-slate-400 sm:ml-auto">
              Free public data is limited; connected providers return more.
            </p>
          </div>
        </form>
      </section>

      {loading ? (
        <div className="flex items-center gap-3 rounded-xl border border-electric-200 bg-electric-50 px-4 py-3 text-sm text-electric-800 dark:border-electric-900 dark:bg-electric-950/40 dark:text-electric-200">
          <Icon name="spinner" className="animate-spin" />
          {loadingStep || "Loading…"}
        </div>
      ) : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {health && !health.ok ? (
        <Alert tone="error">
          {health.service?.message || health.notice || "The Trends service is not reachable."} The local `python-trends` service normally starts with `npm run dev`.
        </Alert>
      ) : null}
      {notice ? <Alert tone="info">{notice}</Alert> : null}
      {interest?.storageWarning ? <Alert tone="info">{interest.storageWarning}</Alert> : null}
      {regions?.storageWarning ? <Alert tone="info">{regions.storageWarning}</Alert> : null}

      {!hasResults ? <Onboarding /> : null}

      {hasResults ? (
        <section className="space-y-4">
          <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-midnight-700 dark:bg-midnight-900 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">Step 2 · Review</p>
              <h2 className="mt-0.5 truncate text-xl font-semibold">{stored?.term || primary || "Results"}</h2>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <MetaChip icon="earth-americas">{COUNTRY_OPTIONS.find((option) => option.value === country)?.label || country}</MetaChip>
                <MetaChip icon="calendar-days">{TIMEFRAME_OPTIONS.find((option) => option.value === timeframe)?.label || timeframe}</MetaChip>
                <MetaChip icon="language">{LANGUAGE_OPTIONS.find((option) => option.value === language)?.label || language}</MetaChip>
                <MetaChip icon="database">{interest?.source || stored?.source || "Google Trends"}</MetaChip>
              </div>
            </div>
          </div>

          <Tabs tabs={tabs} active={activeTab} onChange={setActiveTab} />

          {activeTab === "overview" ? (
            <div className="space-y-4">
              {hasChart ? (
                <InterestChart
                  series={seriesForChart}
                  source={interest?.source || "Stored Google Trends data"}
                  collectedAt={interest?.collected_at}
                  cached={interest?.cached}
                  timeframe={interest?.data?.timeframe || timeframe}
                />
              ) : (
                <EmptyState title="No interest timeline yet.">
                  Run a fresh search or load saved data to draw the interest chart.
                </EmptyState>
              )}

              {stored && !stored.found ? <EmptyState title="No stored Trends data yet.">{stored.notice}</EmptyState> : null}

              {stored?.found || interest ? (
                <Card
                  title="Export this research"
                  description="Every CSV repeats the “relative index, not search volume” notice."
                >
                  <div className="flex flex-wrap gap-2">
                    {["interest", "regions", "related-queries", "related-topics"].map((kind) => (
                      <a
                        key={kind}
                        href={`${exportBase}&kind=${kind}`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium transition-colors hover:bg-slate-50 dark:border-midnight-700 dark:hover:bg-midnight-800"
                      >
                        <Icon name="file-csv" className="text-[10px] text-slate-400" />
                        {kind.replace("-", " ")}
                      </a>
                    ))}
                  </div>
                </Card>
              ) : null}
            </div>
          ) : null}

          {activeTab === "regions" ? (
            regionRows.length ? (
              <Card
                title="Interest by region"
                description="Relative 0–100 within this keyword and country; not search volume."
              >
                <DataTable
                  columns={[
                    { header: "Region", cell: (row) => row.regionName },
                    { header: "Code", cell: (row) => row.regionCode || "—" },
                    { header: "Interest", cell: (row) => Math.round(row.interestScore) },
                  ]}
                  rows={regionRows}
                  emptyMessage="No regional rows returned."
                  getRowKey={(row) => `${row.regionName}-${row.regionCode || ""}`}
                />
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  {regions?.source || "Google Trends"} · {regions?.notice || "Region scores are normalized within the selected country."}
                </p>
              </Card>
            ) : (
              <EmptyState title="No regional data yet.">Run a fresh search to collect interest by region.</EmptyState>
            )
          ) : null}

          {activeTab === "related" ? (
            hasRelated ? (
              <div className="space-y-4">
                <RelatedTable
                  title="Top related queries"
                  rows={topQueryRows}
                  emptyMessage="No top related queries returned for this keyword."
                />
                <RelatedTable
                  title="Rising related queries"
                  rows={risingQueryRows}
                  emptyMessage="No rising queries returned. Google omits these for low-volume terms."
                />
                <RelatedTable
                  title="Top related topics"
                  labelHeader="Topic"
                  rows={topTopicRows}
                  emptyMessage="No related topics returned."
                />
                <RelatedTable
                  title="Rising related topics"
                  labelHeader="Topic"
                  rows={risingTopicRows}
                  emptyMessage="No rising topics returned."
                />
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Rising values are growth percentages, not volume. Empty lists stay empty — nothing is invented.
                </p>
              </div>
            ) : (
              <EmptyState title="No related data yet.">Run a fresh search to collect related queries and topics.</EmptyState>
            )
          ) : null}

          {activeTab === "ideas" ? (
            hasIdeas ? (
              <div className="space-y-4">
                {suggestionRows.length ? (
                  <Card title="Suggestions" description="More terms to add to your research list.">
                    <div className="flex flex-wrap gap-2">
                      {suggestionRows.map((item, index) => (
                        <span key={`${item.type}-${item.title}-${index}`} className="rounded-full border border-slate-200 px-3 py-1 text-xs dark:border-midnight-700">
                          {item.title}
                          {item.type ? <span className="ml-1 text-slate-400">({item.type})</span> : null}
                        </span>
                      ))}
                    </div>
                  </Card>
                ) : null}

                {trending ? (
                  <Card
                    title={`Trending searches · ${COUNTRY_OPTIONS.find((option) => option.value === country)?.label || country}`}
                    description="What people are searching right now. Unavailable countries are reported honestly."
                  >
                    {trending.error ? (
                      <Alert tone="info">{trending.error}</Alert>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {trendingRows.slice(0, 50).map((item, index) => (
                          <span key={`${item.title}-${index}`} className="rounded-full border border-slate-200 px-3 py-1 text-xs dark:border-midnight-700">
                            {item.title}
                          </span>
                        ))}
                        {!trendingRows.length ? <p className="text-sm text-slate-500">No trending searches returned.</p> : null}
                        {trendingRows.length > 50 ? (
                          <p className="text-sm text-slate-500">Showing the first 50 of {trendingRows.length} trending searches.</p>
                        ) : null}
                      </div>
                    )}
                  </Card>
                ) : (
                  <EmptyState title="Trending searches not loaded yet.">
                    Choose a country above and press “Trending now” to load them.
                  </EmptyState>
                )}
              </div>
            ) : (
              <EmptyState title="No ideas yet.">
                Run a search for suggestions, or press “Trending now” for live trending searches.
              </EmptyState>
            )
          ) : null}

          {activeTab === "history" ? (
            <div className="space-y-4">
              <Card title="Collection history" description="Previous searches saved to your workspace.">
                <DataTable
                  columns={[
                    { header: "Keyword(s)", cell: (row) => row.keyword },
                    { header: "Country", cell: (row) => row.countryCode },
                    { header: "Status", cell: (row) => row.status },
                    { header: "Source", cell: (row) => row.source },
                    { header: "Collected", cell: (row) => new Date(row.collectedAt).toLocaleString() },
                    {
                      header: "",
                      cell: (row) => (
                        <Button
                          variant="secondary"
                          className="px-2 py-1 text-xs"
                          onClick={() => {
                            setTerm(row.keyword.split(",")[0].trim());
                            setCountry(row.countryCode);
                            setCompareTerms("");
                            setCompareOpen(false);
                          }}
                        >
                          Use
                        </Button>
                      ),
                    },
                  ]}
                  rows={history.collections || []}
                  emptyMessage="No Trends collections recorded yet."
                  getRowKey={(row) => row.id}
                />
                <Pagination
                  page={historyPage}
                  pageSize={10}
                  total={history.pagination?.total || 0}
                  onPageChange={(page) => loadHistory(page)}
                  loading={loading}
                  itemLabel="collections"
                />
              </Card>

              <Card
                title="Saved Google Ads / Search Console history"
                description="Interest stored by the metrics refresh and your verified Google properties."
                actions={
                  <Button variant="secondary" onClick={loadLegacy} disabled={loading || term.trim().length < 2}>
                    <Icon name="clock-rotate-left" className="mr-1.5 text-xs" />
                    Load history
                  </Button>
                }
              >
                {legacyResult && !legacyResult.found ? (
                  <EmptyState title="Keyword not stored yet.">{legacyResult.notice}</EmptyState>
                ) : legacyResult?.found ? (
                  legacySources.length === 0 ? (
                    <EmptyState title="No trend data yet.">Refresh Google Ads metrics to build a stored series.</EmptyState>
                  ) : (
                    <div className="grid gap-4 lg:grid-cols-2">
                      {legacySources.map((source) => (
                        <TrendChart key={source} source={source} points={legacyResult.series[source]} />
                      ))}
                    </div>
                  )
                ) : (
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    Enter a keyword above, then load saved Ads / Search Console history.
                  </p>
                )}
              </Card>

              {legacyCompare && legacyCompare.markets.length > 1 ? (
                <Card title={`Country comparison: ${legacyCompare.term}`}>
                  <DataTable
                    columns={[
                      { header: "Market", cell: (row) => `${row.country}/${row.language}` },
                      { header: "Volume", cell: (row) => row.searchVolume ?? "—" },
                      { header: "Interest", cell: (row) => row.interestIndex ?? "—" },
                      { header: "Trend points", cell: (row) => row.trendPoints ?? 0 },
                      { header: "Last updated", cell: (row) => (row.lastUpdated ? new Date(row.lastUpdated).toLocaleString() : "—") },
                    ]}
                    rows={legacyCompare.markets}
                    getRowKey={(row) => row.country}
                  />
                  <Alert tone="info">{legacyCompare.notice}</Alert>
                </Card>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
