"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MARKETS } from "@/lib/markets";
import { chunkTerms } from "@/lib/chunk";
import { Alert, Button, Loading, PageHeader, Pagination, ProgressNotice, SelectField, TextField } from "@/components/ui";
import { Icon } from "@/components/Icon";
import Link from "next/link";
import { DataTable } from "@/components/DataTable";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { summarizeSeoDifficulty } from "@/lib/intelligence/difficulty";

const marketOptions = MARKETS.map((market) => ({ value: market.code, label: market.label }));
const PAGE_SIZE = DEFAULT_PAGE_SIZE;

const SOURCE_LABELS = {
  verified: "Verified",
  third_party: "Third-party",
  internal: "Internal",
  sample: "Sample",
};

const SEO_TONES = {
  not_analyzed: "bg-slate-100 text-slate-600 dark:bg-midnight-800 dark:text-slate-300",
  very_easy: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  easy: "bg-lime-100 text-lime-800 dark:bg-lime-950 dark:text-lime-200",
  medium: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  hard: "bg-orange-100 text-orange-900 dark:bg-orange-950 dark:text-orange-200",
  very_hard: "bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-200",
};

const SEO_BARS = {
  very_easy: "bg-emerald-500",
  easy: "bg-lime-500",
  medium: "bg-amber-500",
  hard: "bg-orange-500",
  very_hard: "bg-rose-500",
};

const SEO_FILTERS = [
  { value: "all", label: "All SEO levels" },
  { value: "very_easy", label: "Very easy (0–20)" },
  { value: "easy", label: "Easy (21–40)" },
  { value: "medium", label: "Medium (41–60)" },
  { value: "hard", label: "Hard (61–80)" },
  { value: "very_hard", label: "Very hard (81–100)" },
  { value: "not_analyzed", label: "Not analyzed" },
];

const ADS_FILTERS = [
  { value: "all", label: "All Ads levels" },
  { value: "LOW", label: "LOW" },
  { value: "MEDIUM", label: "MEDIUM" },
  { value: "HIGH", label: "HIGH" },
  { value: "unavailable", label: "Unavailable" },
];

function seoForRow(row) {
  return summarizeSeoDifficulty(row.metrics);
}

function adsLevelRank(level) {
  return { LOW: 1, MEDIUM: 2, HIGH: 3 }[level] ?? 0;
}

function isLowSeoHighAds(row) {
  const seo = seoForRow(row);
  const ads = metricSummary(row);
  return Boolean(seo && seo.score !== null && seo.score <= 40 && ads.competition === "HIGH");
}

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
  const competitionIndex = pick("competition_index", "verified");
  const bidLow = pick("bid_low", "verified");
  const bidHigh = pick("bid_high", "verified");
  const interest = pick("interest_index", "third_party");
  const keywordDifficulty = pick("keyword_difficulty", "third_party");
  const volumeSource = volume?.source || null;
  const source = volume?.source || interest?.source || null;
  const updated = rows.length > 0 ? rows.map((metric) => metric.capturedAt).sort().reverse()[0] : null;
  return {
    volume: volume ? Number(volume.value) : null,
    competition: competition ? String(competition.textValue || competition.value || "").toUpperCase() : null,
    competitionIndex: competitionIndex ? Number(competitionIndex.value) : null,
    bids: bidLow && bidHigh ? `${Number(bidLow.value)} – ${Number(bidHigh.value)}` : null,
    interest: interest ? Number(interest.value) : null,
    keywordDifficulty: keywordDifficulty ? Number(keywordDifficulty.value) : null,
    source,
    volumeSource,
    updated,
  };
}

export default function ExplorerPage() {
  const [term, setTerm] = useState("");
  const [country, setCountry] = useState("US");
  const [rows, setRows] = useState(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState(() => new Set());
  const [filter, setFilter] = useState("");
  const [fetching, setFetching] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [progress, setProgress] = useState(null);
  const [guest, setGuest] = useState(null);
  const [seoFilter, setSeoFilter] = useState("all");
  const [adsFilter, setAdsFilter] = useState("all");
  const [opportunityOnly, setOpportunityOnly] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const refreshTimers = useRef([]);

  const load = useCallback(async (targetPage = 0, { keepSelection = false } = {}) => {
    setError("");
    if (!keepSelection) setSelected(new Set());
    try {
      const params = new URLSearchParams({
        limit: String(PAGE_SIZE),
        offset: String(Math.max(0, targetPage) * PAGE_SIZE),
      });
      const response = await fetch(`/api/keywords?${params.toString()}`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not load keywords");
      setRows(body.keywords);
      setTotal(Number(body.total) || body.keywords.length);
      setGuest(body.guest || null);
      setPage(Math.max(0, targetPage));
      return body;
    } catch (err) {
      setError(err.message);
      return null;
    }
  }, []);

  useEffect(() => {
    load(0);
    return () => {
      refreshTimers.current.forEach((timer) => clearTimeout(timer));
      refreshTimers.current = [];
    };
  }, [load]);

  const visibleRows = useMemo(() => {
    const list = rows || [];
    return list.filter((row) => {
      const seo = seoForRow(row);
      const ads = metricSummary(row);
      if (seoFilter === "not_analyzed") {
        if (seo) return false;
      } else if (seoFilter !== "all") {
        if (!seo || seo.labelKey !== seoFilter) return false;
      }
      if (adsFilter === "unavailable") {
        if (ads.competition || ads.competitionIndex !== null) return false;
      } else if (adsFilter !== "all") {
        if (ads.competition !== adsFilter) return false;
      }
      if (opportunityOnly && !isLowSeoHighAds(row)) return false;
      return true;
    });
  }, [rows, seoFilter, adsFilter, opportunityOnly]);

  const opportunityCount = useMemo(
    () => (rows || []).filter((row) => isLowSeoHighAds(row)).length,
    [rows],
  );

  function clearRefreshTimers() {
    refreshTimers.current.forEach((timer) => clearTimeout(timer));
    refreshTimers.current = [];
  }

  function toggle(id) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setSelected((current) => (current.size === visibleRows.length ? new Set() : new Set(visibleRows.map((row) => row.id))));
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
      await load(0);
    } catch (err) {
      setError(err.message);
    } finally {
      setRemoving(false);
    }
  }

  function finishProgress(title, detail) {
    setProgress({ done: true, title, detail });
    refreshTimers.current.push(setTimeout(() => setProgress(null), 2500));
  }

  // The save endpoint schedules a server-side metrics refresh. Poll the list so
  // the new values appear as soon as providers return and the user gets visible,
  // honest progress instead of a silent wait.
  function watchSavedKeyword(keyword) {
    clearRefreshTimers();
    setFetching(true);
    setProgress({
      title: "Fetching metrics automatically",
      detail: `Collecting Google Ads and Google Trends data for “${keyword.term}”. The table updates as soon as values arrive.`,
    });
    const startedAt = Date.now();
    const delays = [2500, 4000, 6000, 9000, 13000, 18000, 24000, 31000, 39000];

    const poll = async (index) => {
      const body = await load(0, { keepSelection: true });
      if (!body) {
        setFetching(false);
        setProgress(null);
        return;
      }
      const row = (body.keywords || []).find((item) => item.id === keyword.id);
      if ((row?.metrics?.length || 0) > 0) {
        setFetching(false);
        setMessage("");
        finishProgress("Metrics updated", `“${keyword.term}” now shows the latest data from the configured providers.`);
        return;
      }
      if (Date.now() - startedAt >= 45000) {
        setFetching(false);
        setProgress(null);
        setMessage("Keyword saved. Metrics are still being collected in the background — refresh in a moment.");
        return;
      }
      if (index + 1 < delays.length) {
        refreshTimers.current.push(setTimeout(() => poll(index + 1), delays[index + 1] - delays[index]));
      } else {
        refreshTimers.current.push(setTimeout(() => poll(index), 6000));
      }
    };

    refreshTimers.current.push(setTimeout(() => poll(0), delays[0]));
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
      if (body.guest) setGuest(body.guest);
      setError(body.error || "Could not save keyword");
      return;
    }
    if (body.guest) setGuest(body.guest);
    setTerm("");
    await load(0);
    if (body.metricsScheduled) {
      watchSavedKeyword(body.keyword);
    } else {
      setMessage("Saved. Automatic metrics could not be scheduled; use Fetch metrics for this page.");
    }
  }

  async function fetchMetrics() {
    if (!rows || rows.length === 0) return;
    clearRefreshTimers();
    setFetching(true);
    setError("");
    setMessage("");
    setProgress({
      title: "Fetching metrics for this page",
      detail: `Collecting data for ${rows.length} keyword${rows.length === 1 ? "" : "s"} from the configured providers…`,
    });
    try {
      const groups = new Map();
      for (const row of rows) {
        const key = `${row.country}|${row.language}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(row.term);
      }
      const outcomes = [];
      const chunks = [...groups.entries()].flatMap(([key, terms]) => {
        const [groupCountry, groupLanguage] = key.split("|");
        return chunkTerms(terms).map((chunk) => ({ groupCountry, groupLanguage, chunk }));
      });
      for (const [index, { groupCountry, groupLanguage, chunk }] of chunks.entries()) {
        setProgress({
          title: "Fetching metrics for this page",
          detail: `Collecting ${chunk.length} keyword${chunk.length === 1 ? "" : "s"}… (${index + 1} of ${chunks.length} batches)`,
        });
        const response = await fetch("/api/metrics", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ terms: chunk, country: groupCountry, language: groupLanguage }),
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not fetch metrics");
        outcomes.push(...body.providers.map((provider) => `${provider.id}: ${provider.status}${provider.error ? ` (${provider.error})` : ""}`));
      }
      await load(page, { keepSelection: true });
      setFetching(false);
      setMessage(`Metrics run finished — ${outcomes.join(" · ")}`);
      finishProgress("Metrics run finished", "The table now shows every value the configured providers returned.");
    } catch (err) {
      setError(err.message);
      setFetching(false);
      setProgress(null);
    }
  }

  async function analyzeCompetition() {
    if (!rows || rows.length === 0) return;
    clearRefreshTimers();
    setAnalyzing(true);
    setError("");
    setMessage("");
    setProgress({
      title: "Analyzing SEO competition",
      detail: "Using the existing SerpAPI top-10 organic results and Google Ads metrics. Cached SERP snapshots are reused for 6 hours.",
    });
    try {
      const groups = new Map();
      for (const row of rows) {
        const key = `${row.country}|${row.language}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(row.term);
      }
      const analysed = [];
      for (const [key, terms] of groups.entries()) {
        const [groupCountry, groupLanguage] = key.split("|");
        for (const [index, chunk] of chunkTerms(terms, 25).entries()) {
          setProgress({
            title: "Analyzing SEO competition",
            detail: `Fetching top-10 organic results for ${chunk.length} keyword${chunk.length === 1 ? "" : "s"}… (batch ${index + 1})`,
          });
          const response = await fetch("/api/competition", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              terms: chunk,
              country: groupCountry,
              language: groupLanguage,
              refreshAds: true,
            }),
          });
          const body = await response.json();
          if (!response.ok) throw new Error(body.error || "Competition analysis failed");
          analysed.push(...(body.keywords || []));
        }
      }
      await load(page, { keepSelection: true });
      const scored = analysed.filter((item) => item.seo?.score !== null && item.seo?.score !== undefined).length;
      const insufficient = analysed.length - scored;
      const adsUnavailable = analysed.some((item) => !item.ads?.available);
      const parts = [
        `${scored} keyword${scored === 1 ? "" : "s"} scored`,
        insufficient > 0 ? `${insufficient} need more stored SERP results` : null,
        adsUnavailable ? "Google Ads competition unavailable for some terms (check credentials)" : null,
      ].filter(Boolean);
      setMessage(`${parts.join(". ")}.`);
      finishProgress("Competition analysis finished", "SEO difficulty and Ads competition now reflect the latest available data.");
    } catch (err) {
      setError(err.message);
      setProgress(null);
    } finally {
      setAnalyzing(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Keyword Explorer"
        description="Store terms and fetch metrics from configured providers. SEO difficulty is an estimated organic score; paid-search competition is shown separately (verified Google Ads or third-party DataForSEO). Missing provider data is shown honestly as unavailable."
      />
      {guest ? (
        <div className="flex flex-col gap-3 rounded-xl border border-electric-200 bg-electric-50 p-4 dark:border-electric-900 dark:bg-electric-950/40 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-electric-600 text-[11px] font-semibold text-white">
                {guest.remaining}
              </span>
              <p className="text-sm font-semibold text-electric-900 dark:text-electric-100">
                {guest.limited
                  ? "You have used all free guest keywords"
                  : `${guest.remaining} of ${guest.limit} free guest keywords left`}
              </p>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-electric-800/80 dark:text-electric-200/80">
              {guest.limited
                ? "Create a free account to keep searching, save more keywords, and keep everything you already saved."
                : "No account needed to try it. Your saved keywords stay on this device until you sign in, then they move to your account."}
            </p>
          </div>
          <div className="flex shrink-0 gap-2">
            <Link
              href="/login?mode=register&next=%2Fexplorer"
              className="rounded-lg bg-electric-600 px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-electric-500"
            >
              Create free account
            </Link>
            <Link
              href="/login?next=%2Fexplorer"
              className="rounded-lg border border-electric-300 px-3 py-1.5 text-sm font-medium text-electric-800 transition-colors hover:bg-white dark:border-electric-800 dark:text-electric-200 dark:hover:bg-midnight-900"
            >
              Sign in
            </Link>
          </div>
        </div>
      ) : null}
      <form onSubmit={onSubmit} className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-midnight-700 dark:bg-midnight-900 sm:grid-cols-[1fr_160px_auto]">
        <TextField label="Keyword" value={term} onChange={(event) => setTerm(event.target.value)} required />
        <SelectField label="Market" value={country} onChange={(event) => setCountry(event.target.value)} options={marketOptions} />
        <Button type="submit" className="self-end" disabled={Boolean(guest?.limited)}>Save keyword</Button>
      </form>
      {rows && rows.length > 0 ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" onClick={fetchMetrics} disabled={fetching}>
            {fetching ? (
              <>
                <Icon name="spinner" className="mr-1.5 animate-spin text-xs" />
                Fetching metrics…
              </>
            ) : (
              <>
                <Icon name="arrows-rotate" className="mr-1.5 text-xs" />
                Fetch metrics for this page
              </>
            )}
          </Button>
          <Button variant="secondary" onClick={analyzeCompetition} disabled={fetching || analyzing}>
            {analyzing ? (
              <>
                <Icon name="spinner" className="mr-1.5 animate-spin text-xs" />
                Analyzing competition…
              </>
            ) : (
              <>
                <Icon name="chart-line" className="mr-1.5 text-xs" />
                Analyze SEO competition
              </>
            )}
          </Button>
          <Button variant="secondary" onClick={removeSelected} disabled={removing || fetching || selected.size === 0}>
            {removing ? "Removing…" : `Remove ${selected.size || ""} selected`}
          </Button>
          <label className="text-sm">
            Filter this page
            <input
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder="Type to filter rows…"
              className="ml-2 w-44 rounded-md border border-slate-300 bg-transparent px-2 py-1.5 text-sm dark:border-midnight-700"
            />
          </label>
          <label className="text-sm">
            SEO
            <select
              value={seoFilter}
              onChange={(event) => setSeoFilter(event.target.value)}
              className="ml-2 rounded-md border border-slate-300 bg-transparent px-2 py-1.5 text-sm dark:border-midnight-700"
            >
              {SEO_FILTERS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            Ads
            <select
              value={adsFilter}
              onChange={(event) => setAdsFilter(event.target.value)}
              className="ml-2 rounded-md border border-slate-300 bg-transparent px-2 py-1.5 text-sm dark:border-midnight-700"
            >
              {ADS_FILTERS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 rounded-full border border-slate-300 px-3 py-1.5 text-sm dark:border-midnight-700">
            <input
              type="checkbox"
              checked={opportunityOnly}
              onChange={(event) => setOpportunityOnly(event.target.checked)}
              className="h-4 w-4"
            />
            Low SEO / high Ads competition ({opportunityCount})
          </label>
          <p className="text-xs text-slate-500">
            Google Ads metrics require configured credentials (see Settings). Google Trends interest is a free fallback and is labelled as a third-party estimate.
          </p>
        </div>
      ) : null}
      {progress ? <ProgressNotice title={progress.title} detail={progress.detail} done={progress.done} /> : null}
      {message ? <Alert tone="success">{message}</Alert> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {rows === null ? (
        <Loading label="Loading keywords…" />
      ) : (
        <>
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
                key: "seo",
                label: "SEO difficulty (est.)",
                sortValue: (row) => {
                  const seo = seoForRow(row);
                  return seo && seo.score !== null ? seo.score : -1;
                },
                filterValue: (row) => {
                  const seo = seoForRow(row);
                  return seo ? `${seo.label} ${seo.score ?? ""}` : "not analyzed";
                },
                render: (row) => {
                  const seo = seoForRow(row);
                  const dataForSeo = metricSummary(row).keywordDifficulty;
                  const thirdParty = dataForSeo === null ? null : (
                    <div className="mt-1 text-[10px] text-slate-500" title="Third-party keyword difficulty from DataForSEO Labs, kept separate from the internal SEO estimate.">
                      DataForSEO {dataForSeo}/100
                    </div>
                  );
                  if (!seo || seo.score === null) {
                    return (
                      <div className="min-w-[120px]" title="Save the keyword and run SEO analysis to score it.">
                        <span className="text-slate-500">—</span>
                        {thirdParty}
                      </div>
                    );
                  }
                  return (
                    <div className="min-w-[120px]" title={`${seo.label} · confidence: ${seo.confidence}${seo.note ? ` · ${seo.note}` : ""}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${SEO_TONES[seo.labelKey] || SEO_TONES.not_analyzed}`}>
                          {seo.label}
                        </span>
                        <span className="text-xs font-semibold tabular-nums">{seo.score}</span>
                      </div>
                      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-midnight-700">
                        <div className={`h-full rounded-full ${SEO_BARS[seo.labelKey] || "bg-slate-400"}`} style={{ width: `${seo.score}%` }} />
                      </div>
                      <div className="mt-0.5 text-[10px] uppercase tracking-wide text-slate-400">estimated · {seo.confidence} confidence</div>
                      {thirdParty}
                    </div>
                  );
                },
              },
              {
                key: "adsCompetition",
                label: "Paid-search competition",
                sortValue: (row) => adsLevelRank(metricSummary(row).competition),
                render: (row) => {
                  const summary = metricSummary(row);
                  if (!summary.competition && summary.competitionIndex === null) {
                    return <span className="text-slate-500">—</span>;
                  }
                  const level = summary.competition;
                  const tone = level === "HIGH"
                    ? "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200"
                    : level === "MEDIUM"
                      ? "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200"
                      : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200";
                  return (
                    <div>
                      {level ? <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${tone}`}>{level}</span> : <span className="text-slate-500">—</span>}
                      {summary.competitionIndex !== null ? (
                        <div className="mt-0.5 text-[10px] text-slate-400">index {summary.competitionIndex}/100 · paid</div>
                      ) : null}
                    </div>
                  );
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
                  const summary = metricSummary(row);
                  if (summary.volume !== null && summary.volumeSource) {
                    return <span className="rounded-full bg-slate-100 px-2 py-1 text-xs dark:bg-midnight-800">{SOURCE_LABELS[summary.volumeSource] || summary.volumeSource}</span>;
                  }
                  if (row.volumeEstimate?.state === "estimated") {
                    return (
                      <span
                        className="rounded-full bg-amber-100 px-2 py-1 text-xs text-amber-900 dark:bg-amber-900 dark:text-amber-100"
                        title={`Very low confidence. ${row.volumeEstimate.methodology}`}
                      >
                        Estimated (Trends calibration)
                      </span>
                    );
                  }
                  if (summary.source) return <span className="rounded-full bg-slate-100 px-2 py-1 text-xs dark:bg-midnight-800">{SOURCE_LABELS[summary.source] || summary.source}</span>;
                  return <span className="text-slate-500">—</span>;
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
            rows={visibleRows}
            getRowKey={(row) => row.id}
            emptyMessage="No stored keywords."
          />
          <Pagination
            page={page}
            pageSize={PAGE_SIZE}
            total={total}
            loading={fetching || removing}
            itemLabel="keywords"
            onPageChange={(nextPage) => {
              setFilter("");
              load(nextPage);
            }}
          />
        </>
      )}
    </div>
  );
}
