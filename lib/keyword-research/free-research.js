// Free AI Research evidence collectors. These reuse the existing SERP provider
// and the existing Python Google Trends service; no duplicate integrations.

import { runSerpLookup } from "../serp";
import { fetchInterest, fetchRelated } from "../trendsModule";
import { analyzeTrendSeries } from "./trend-analysis";

function errorKind(error) {
  return String(error?.kind || error?.name || "provider_error");
}

function relatedBuckets(response, term) {
  const buckets = response?.data?.related?.[term] || {};
  const normalize = (items, type) =>
    (Array.isArray(items) ? items : [])
      .map((item) => ({
        term: String(item?.label || "").trim(),
        type,
        score: Number.isFinite(Number(item?.score)) ? Number(item.score) : null,
      }))
      .filter((item) => item.term.length >= 2)
      .slice(0, 25);
  return {
    top: normalize(buckets.top, "TOP"),
    rising: normalize(buckets.rising, "RISING"),
  };
}

export async function collectSerpEvidence({
  term,
  country,
  language,
  userId,
  force = false,
  lookup = runSerpLookup,
} = {}) {
  try {
    const response = await lookup({ term, country, language, force, userId });
    const rows = (Array.isArray(response?.results) ? response.results : [])
      .map((row, index) => ({
        rank: Number.isFinite(Number(row?.rank ?? row?.position)) ? Number(row.rank ?? row.position) : index + 1,
        url: String(row?.url || ""),
        title: String(row?.title || "").trim(),
        snippet: row?.snippet ? String(row.snippet).trim() : null,
      }))
      .filter((row) => row.url && row.title)
      .sort((a, b) => a.rank - b.rank)
      .slice(0, 10);

    if (!response?.configured) {
      return {
        state: "not_configured",
        rows: [],
        provider: null,
        sourceLabel: null,
        capturedAt: null,
        cached: false,
        notice: response?.notice || "No external SERP provider is configured.",
      };
    }
    if (response?.error) {
      return {
        state: "failed",
        rows: [],
        provider: response.provider || null,
        sourceLabel: response.sourceLabel || null,
        capturedAt: response.capturedAt || null,
        cached: Boolean(response.cached),
        error: response.reason || response.error,
        notice: response.notice || "The SERP provider did not return rows.",
      };
    }
    return {
      state: rows.length > 0 ? "ok" : "empty",
      rows,
      provider: response.provider || null,
      sourceLabel: response.sourceLabel || null,
      capturedAt: response.capturedAt || null,
      cached: Boolean(response.cached),
      notice: response.notice || null,
    };
  } catch (error) {
    return {
      state: "failed",
      rows: [],
      provider: null,
      error: errorKind(error),
      notice: "The SERP lookup failed; SEO difficulty cannot be estimated without organic results.",
    };
  }
}

export async function collectTrendsEvidence({
  term,
  country,
  language,
  userId,
  timeoutMs = 30_000,
  interest = fetchInterest,
  related = fetchRelated,
} = {}) {
  const body = { keywords: [term], country, language, timeframe: "today 12-m" };
  const [interestResult, relatedResult] = await Promise.allSettled([
    interest({ userId, body, timeoutMs }),
    related({ userId, body, timeoutMs }),
  ]);

  const interestOk = interestResult.status === "fulfilled";
  const relatedOk = relatedResult.status === "fulfilled";
  const series = interestOk
    ? interestResult.value?.data?.series?.[term] || Object.values(interestResult.value?.data?.series || {})[0] || []
    : [];
  const analysis = analyzeTrendSeries(series, { valueKind: "relative_interest" });
  const buckets = relatedOk ? relatedBuckets(relatedResult.value, term) : { top: [], rising: [] };
  const errors = [];
  if (!interestOk) errors.push(errorKind(interestResult.reason));
  if (!relatedOk) errors.push(errorKind(relatedResult.reason));

  const notConfigured = errors.length > 0 && [interestResult, relatedResult]
    .filter((result) => result.status === "rejected")
    .every((result) => errorKind(result.reason) === "not_configured");

  return {
    state: interestOk || relatedOk ? "ok" : notConfigured ? "not_configured" : "failed",
    interestState: interestOk ? "ok" : notConfigured ? "not_configured" : "failed",
    relatedState: relatedOk ? "ok" : notConfigured ? "not_configured" : "failed",
    series,
    analysis,
    related: buckets,
    provider: interestOk ? interestResult.value?.provider || null : relatedOk ? relatedResult.value?.provider || null : null,
    cached: Boolean(interestResult.value?.cached || relatedResult.value?.cached),
    errors,
    notice: interestOk
      ? interestResult.value?.notice || "Google Trends values are relative indices (0–100), not search volume."
      : "Google Trends data is unavailable. No search volume was inferred.",
  };
}
