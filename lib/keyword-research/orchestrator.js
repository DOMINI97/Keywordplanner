// Hybrid keyword research orchestrator.
//
// Two modes:
//   free_ai      AI suggestions + Google Trends + organic SERP + internal SEO
//                difficulty. No paid keyword-volume API is called.
//   google_data  The same evidence plus verified Google Ads keyword metrics.
//
// Every provider call is best-effort. A failure is reported in `providers` and
// the corresponding value stays null; it is never replaced with a guess.

import { prisma } from "../db";
import { normalizeTerm, upsertKeywordRecord } from "../keywords";
import { isKnownMarket } from "../markets";
import { isKnownLanguage } from "../languages";
import { classifyIntent, INTENT_LABELS } from "../intelligence/intent";
import { clusterKeywords } from "../intelligence/clustering";
import { persistInternalMetric } from "../intelligence";
import { generateLocalCombinations } from "../providers/combinations";
import { estimateSearchVolume, ESTIMATE_NOTICE } from "../estimate";
import { buildCacheKey, readCache, writeCache } from "../cache";
import {
  AI_PROVIDER_LABELS,
  AI_TASKS,
  aiCacheTtlMs,
  aiDefaults,
  isAiMode,
  isAiProvider,
  modelForProvider,
  resolveProviderPlan,
  runAiTask,
} from "../ai/ai-manager";
import { getAiPreference } from "../ai/preferences";
import {
  buildKeywordGenerationPrompt,
  keywordGenerationSchema,
  sanitizeKeywordGeneration,
} from "../ai/prompts/keyword-generation";
import {
  buildSearchIntentPrompt,
  sanitizeSearchIntent,
  searchIntentSchema,
} from "../ai/prompts/search-intent";
import {
  buildKeywordClusteringPrompt,
  keywordClusteringSchema,
  sanitizeKeywordClustering,
} from "../ai/prompts/keyword-clustering";
import {
  buildContentAnalysisPrompt,
  contentAnalysisSchema,
  sanitizeContentAnalysis,
} from "../ai/prompts/content-analysis";
import { toPlainJson } from "../ai/json";
import { collectSerpEvidence, collectTrendsEvidence } from "./free-research";
import { collectGoogleAdsEvidence } from "./google-data-research";
import { scoreSeoCompetition } from "./competition-score";
import { analyzeMonthlyVolumeTrend, analyzeTrendSeries } from "./trend-analysis";

export const RESEARCH_MODES = {
  free_ai: {
    id: "free_ai",
    label: "Free AI Research",
    description: "AI suggestions, Google Trends and organic SERP analysis. No paid keyword-volume API.",
  },
  google_data: {
    id: "google_data",
    label: "Google Data Research",
    description: "Everything in Free AI Research plus verified Google Ads keyword metrics.",
  },
};

export const RESEARCH_TTL_MS = 6 * 60 * 60 * 1000;
export const DEFAULT_MAX_KEYWORDS = 20;
export const DEFAULT_GOOGLE_ADS_TERMS = 10;

export const RESEARCH_NOTICES = {
  ai: "AI keyword suggestions are generated text, not confirmed searches. The provider and model that produced them are recorded on every run.",
  seo: "SEO difficulty is an internally calculated organic-search estimate (0–100), not a Google metric and not Google Ads competition. It uses stored SERP composition and never invents backlink or authority data.",
  trends: "Google Trends values are relative interest indices (0–100) normalized per request. They are never converted into monthly search volume here.",
  ads: "Google Ads metrics are verified provider data and are labelled separately from third-party estimates and AI suggestions.",
  estimate: ESTIMATE_NOTICE,
  missing: "Unavailable values are shown as null/Unavailable. KeywordLab does not fabricate search volume, CPC, competition, backlinks, authority or rankings.",
};

function clampNumber(value, fallback, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
}

function numericOrNull(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function researchCacheTtlMs(env = process.env) {
  return clampNumber(env.RESEARCH_CACHE_TTL_MS, RESEARCH_TTL_MS, 60_000, 7 * 24 * 60 * 60 * 1000);
}

export function validateResearchInput(input = {}, env = process.env) {
  const term = normalizeTerm(input.term);
  if (term.length < 2 || term.length > 120) {
    throw new Error("Enter a keyword between 2 and 120 characters.");
  }
  const country = String(input.country || "US").toUpperCase();
  if (!isKnownMarket(country)) throw new Error("Choose a supported market.");
  const language = String(input.language || "en").toLowerCase();
  if (!isKnownLanguage(language)) throw new Error("Choose a supported language.");

  const mode = String(input.mode || "free_ai");
  if (!RESEARCH_MODES[mode]) throw new Error("Choose a supported research mode.");

  const aiMode = input.aiMode === undefined || input.aiMode === null || input.aiMode === "" ? null : String(input.aiMode);
  if (aiMode && !isAiMode(aiMode)) throw new Error("Choose a supported AI mode.");
  const aiProvider = input.aiProvider === undefined || input.aiProvider === null || input.aiProvider === "" ? null : String(input.aiProvider);
  if (aiProvider && !isAiProvider(aiProvider)) throw new Error("Choose a supported AI provider.");

  return {
    term,
    country,
    language,
    mode,
    aiMode,
    aiProvider,
    maxKeywords: clampNumber(input.maxKeywords ?? env.RESEARCH_MAX_KEYWORDS, DEFAULT_MAX_KEYWORDS, 5, 30),
    googleAdsTerms: clampNumber(input.googleAdsTerms ?? env.RESEARCH_GOOGLE_ADS_TERMS, DEFAULT_GOOGLE_ADS_TERMS, 1, 20),
  };
}

export function localSuggestionFallback(seed, maxKeywords = DEFAULT_MAX_KEYWORDS) {
  const questions = [
    { term: `how to ${seed}`, kind: "question" },
    { term: `what is ${seed}`, kind: "question" },
    { term: `why ${seed}`, kind: "question" },
  ];
  const seen = new Set([seed]);
  const rows = [];
  for (const entry of [...questions, ...generateLocalCombinations(seed)]) {
    const term = normalizeTerm(entry.term);
    if (term.length < 2 || term.length > 120 || seen.has(term)) continue;
    seen.add(term);
    rows.push({
      keyword: term,
      type: entry.kind === "question" ? "question" : "long_tail",
      intent: classifyIntent(term).label,
      rationale: "Generated by the internal rules engine because no AI provider was available.",
      source: "internal_rules",
    });
    if (rows.length >= maxKeywords) break;
  }
  return rows;
}

function ensureAllTermsClustered(clusters, terms) {
  const assigned = new Set(clusters.flatMap((cluster) => cluster.keywords));
  const remaining = terms.filter((term) => !assigned.has(term));
  if (remaining.length === 0) return clusters;
  return [...clusters, { name: "Other", intent: "unclassified", keywords: remaining, rationale: "", source: "internal_rules" }];
}

function internalClusters(terms) {
  return clusterKeywords(terms, "phrase").map((cluster) => ({
    name: cluster.label,
    intent: "unclassified",
    keywords: cluster.terms,
    rationale: "",
    source: "internal_rules",
  }));
}

function trendInfoFor({ isSeed, mode, trends, monthlySearchVolumes }) {
  const monthly = monthlySearchVolumes?.length ? analyzeMonthlyVolumeTrend(monthlySearchVolumes) : null;
  if (monthly?.state === "ok" && (mode === "google_data" || !isSeed || trends.analysis.state !== "ok")) {
    return {
      state: "ok",
      direction: monthly.direction,
      changePct: monthly.changePct,
      source: "google_ads",
      relative: false,
      confidence: monthly.confidence,
      sampleSize: monthly.sampleSize,
      seasonality: monthly.seasonality,
      notice: monthly.notice,
    };
  }
  if (isSeed && trends.analysis.state === "ok") {
    return {
      state: "ok",
      direction: trends.analysis.direction,
      changePct: trends.analysis.changePct,
      source: "google_trends",
      relative: true,
      confidence: trends.analysis.confidence,
      sampleSize: trends.analysis.sampleSize,
      seasonality: trends.analysis.seasonality,
      notice: trends.analysis.notice,
    };
  }
  if (monthly?.state === "ok") {
    return {
      state: "ok",
      direction: monthly.direction,
      changePct: monthly.changePct,
      source: "google_ads",
      relative: false,
      confidence: monthly.confidence,
      sampleSize: monthly.sampleSize,
      seasonality: monthly.seasonality,
      notice: monthly.notice,
    };
  }
  return {
    state: "not_collected",
    direction: "insufficient_data",
    changePct: null,
    source: null,
    relative: null,
    confidence: "none",
    sampleSize: 0,
    seasonality: { state: "insufficient_data", label: null },
    notice: "No trend series was collected for this keyword. No direction was inferred.",
  };
}

function metricSummary(ads, term) {
  return ads.byTerm.get(term) || null;
}

async function loadStoredSerpByTermDefault({ terms, country, language, userId }) {
  if (!userId || terms.length === 0) return new Map();
  try {
    const rows = await prisma.serpResult.findMany({
      where: {
        keyword: { userId, country, language, term: { in: terms } },
      },
      orderBy: [{ capturedAt: "desc" }, { rank: "asc" }],
      take: Math.min(1200, Math.max(100, terms.length * 30)),
      include: { keyword: { select: { term: true } } },
    });
    const latest = new Map();
    for (const row of rows) {
      const term = row.keyword.term;
      if (!latest.has(term)) latest.set(term, row.capturedAt.getTime());
    }
    const grouped = new Map();
    for (const row of rows) {
      const term = row.keyword.term;
      if (row.capturedAt.getTime() !== latest.get(term)) continue;
      if (!grouped.has(term)) grouped.set(term, []);
      grouped.get(term).push({ rank: row.rank, url: row.url, title: row.title, snippet: row.snippet });
    }
    return grouped;
  } catch {
    return new Map();
  }
}

function buildDataSources({ isSeed, generation, trends, serpRows, serpProvider, adsSummary, difficulty, volumeEstimate, storedSerp }) {
  const sources = new Set();
  sources.add(generation.state === "ai" ? `ai:${generation.provider}` : "keyword_generation:internal_rules");
  if (isSeed && trends.state === "ok") sources.add("google_trends");
  if (serpRows.length > 0) sources.add(`serp:${storedSerp ? "stored" : serpProvider || "external"}`);
  if (adsSummary?.searchVolume) sources.add("google_ads");
  if (difficulty?.score !== null && difficulty?.score !== undefined) sources.add("seo_difficulty:internal_estimate");
  if (volumeEstimate?.state === "estimated") sources.add("volume_estimate:google_trends");
  return [...sources];
}

export async function runResearch({
  term,
  country,
  language,
  mode = "free_ai",
  aiMode,
  aiProvider,
  fallback,
  force = false,
  maxKeywords,
  googleAdsTerms,
  userId,
  deps = {},
} = {}) {
  if (!userId) throw new Error("Sign in to run hybrid research.");
  const input = validateResearchInput({ term, country, language, mode, aiMode, aiProvider, maxKeywords, googleAdsTerms });
  const d = {
    upsertKeywordRecord,
    getAiPreference,
    aiManager: runAiTask,
    collectSerpEvidence,
    collectTrendsEvidence,
    collectGoogleAdsEvidence,
    loadStoredSerp: loadStoredSerpByTermDefault,
    persistMetric: persistInternalMetric,
    createResearchRun: (args) => prisma.researchRun.create(args),
    readCache,
    writeCache,
    ...deps,
  };
  const env = deps.env || process.env;

  let preference = null;
  try {
    preference = await d.getAiPreference(userId);
  } catch {
    preference = null;
  }
  const defaults = aiDefaults(env);
  const effectiveMode = input.aiMode || preference?.mode || defaults.mode;
  const effectiveProvider = input.aiProvider || (isAiProvider(preference?.provider) ? preference.provider : null);
  const effectiveFallback = fallback === undefined ? preference?.fallback ?? defaults.fallback : Boolean(fallback);
  const models = {
    ollama: preference?.ollamaModel || defaults.ollamaModel,
    gemini: preference?.geminiModel || defaults.geminiModel,
  };
  const plan = resolveProviderPlan({ mode: effectiveMode, provider: effectiveProvider, fallback: effectiveFallback });
  const cacheKey = buildCacheKey("research", [
    // Keyword suggestions are shared, but stored SERP snapshots (used for
    // difficulty on non-seed rows) and the saved run id are per user.
    userId,
    input.mode,
    input.term,
    input.country,
    input.language,
    effectiveMode,
    effectiveProvider || "",
    effectiveFallback,
    models.ollama,
    models.gemini,
    input.maxKeywords,
    input.googleAdsTerms,
  ]);
  if (!force) {
    const hit = await d.readCache(cacheKey).catch(() => ({ hit: false }));
    if (hit?.hit && hit.payload) {
      return { ...hit.payload, cached: true };
    }
  }

  const seedKeyword = await d.upsertKeywordRecord({
    term: input.term,
    country: input.country,
    language: input.language,
    userId,
  });

  const aiCall = async ({ task, prompt, schema }) => {
    if (!prompt) return null;
    return d.aiManager({
      task,
      prompt: prompt.prompt,
      system: prompt.system,
      schema,
      mode: effectiveMode,
      provider: effectiveProvider,
      fallback: effectiveFallback,
      models,
      env,
      cache: deps.aiCache !== false,
    });
  };

  const generationPrompt = buildKeywordGenerationPrompt({
    seed: input.term,
    country: input.country,
    language: input.language,
    maxKeywords: input.maxKeywords,
  });
  const generationResult = await aiCall({
    task: "keyword-generation",
    prompt: generationPrompt,
    schema: keywordGenerationSchema,
  });

  let generation;
  let suggestions;
  if (generationResult?.ok) {
    const sanitized = sanitizeKeywordGeneration(generationResult.data, {
      seed: input.term,
      maxKeywords: input.maxKeywords,
    });
    if (sanitized.keywords.length > 0) {
      generation = {
        state: "ai",
        provider: generationResult.provider,
        providerLabel: AI_PROVIDER_LABELS[generationResult.provider] || generationResult.provider,
        model: generationResult.model,
        cached: Boolean(generationResult.cached),
        fallbackUsed: Boolean(generationResult.fallbackUsed),
        attempts: generationResult.attempts || [],
        error: null,
      };
      suggestions = sanitized.keywords;
    } else {
      generation = {
        state: "fallback",
        provider: null,
        model: null,
        cached: false,
        fallbackUsed: false,
        attempts: generationResult.attempts || [],
        error: "The AI returned no usable new keywords.",
      };
    }
  } else {
    generation = {
      state: "fallback",
      provider: null,
      model: null,
      cached: false,
      fallbackUsed: Boolean(generationResult?.fallbackUsed),
      attempts: generationResult?.attempts || [],
      error: generationResult?.error || "No AI provider was available.",
    };
  }
  if (!suggestions) suggestions = localSuggestionFallback(input.term, input.maxKeywords);
  const topics = sanitizeKeywordGeneration(generationResult?.data || { keywords: [], topics: [] }, {
    seed: input.term,
    maxKeywords: 1,
  }).topics;
  const terms = [input.term, ...suggestions.map((entry) => entry.keyword)].filter((termValue, index, all) => all.indexOf(termValue) === index);

  const aiAvailable = generation.state === "ai";
  let intentMap = new Map();
  let intentProvenance = { provider: "internal_rules", model: null, cached: false, fallbackUsed: false, error: null };
  if (aiAvailable) {
    const intentResult = await aiCall({
      task: "search-intent",
      prompt: buildSearchIntentPrompt({ terms }),
      schema: searchIntentSchema,
    });
    if (intentResult?.ok) {
      intentMap = sanitizeSearchIntent(intentResult.data, { terms });
      intentProvenance = {
        provider: intentResult.provider,
        model: intentResult.model,
        cached: Boolean(intentResult.cached),
        fallbackUsed: Boolean(intentResult.fallbackUsed),
        error: null,
      };
    } else {
      intentProvenance = { provider: "internal_rules", model: null, cached: false, fallbackUsed: false, error: intentResult?.error || null };
    }
  }

  let clusters = internalClusters(terms);
  let clusteringProvenance = { provider: "internal_rules", model: null, cached: false, fallbackUsed: false, error: null };
  if (aiAvailable) {
    const clusteringResult = await aiCall({
      task: "keyword-clustering",
      prompt: buildKeywordClusteringPrompt({ terms }),
      schema: keywordClusteringSchema,
    });
    if (clusteringResult?.ok) {
      const aiClusters = sanitizeKeywordClustering(clusteringResult.data, { terms });
      if (aiClusters.length > 0) {
        clusters = ensureAllTermsClustered(aiClusters, terms);
        clusteringProvenance = {
          provider: clusteringResult.provider,
          model: clusteringResult.model,
          cached: Boolean(clusteringResult.cached),
          fallbackUsed: Boolean(clusteringResult.fallbackUsed),
          error: null,
        };
      }
    } else {
      clusteringProvenance = { provider: "internal_rules", model: null, cached: false, fallbackUsed: false, error: clusteringResult?.error || null };
    }
  }

  const [serpEvidence, trendsEvidence] = await Promise.all([
    d.collectSerpEvidence({
      term: input.term,
      country: input.country,
      language: input.language,
      userId,
      force: Boolean(deps.forceSerp),
    }),
    d.collectTrendsEvidence({
      term: input.term,
      country: input.country,
      language: input.language,
      userId,
    }),
  ]);

  let adsEvidence = {
    state: input.mode === "google_data" ? "not_requested" : "not_requested",
    byTerm: new Map(),
    providerStatus: null,
    notice: null,
  };
  if (input.mode === "google_data") {
    adsEvidence = await d.collectGoogleAdsEvidence({
      terms: terms.slice(0, input.googleAdsTerms),
      country: input.country,
      language: input.language,
      userId,
    });
  }

  let contentAnalysis = null;
  let contentProvenance = { provider: null, model: null, cached: false, fallbackUsed: false, error: null };
  if (aiAvailable && serpEvidence.rows.length >= 5) {
    const contentResult = await aiCall({
      task: "content-analysis",
      prompt: buildContentAnalysisPrompt({ term: input.term, serpResults: serpEvidence.rows }),
      schema: contentAnalysisSchema,
    });
    if (contentResult?.ok) {
      contentAnalysis = sanitizeContentAnalysis(contentResult.data);
      contentProvenance = {
        provider: contentResult.provider,
        model: contentResult.model,
        cached: Boolean(contentResult.cached),
        fallbackUsed: Boolean(contentResult.fallbackUsed),
        error: null,
      };
    } else {
      contentProvenance = { provider: null, model: null, cached: false, fallbackUsed: false, error: contentResult?.error || null };
    }
  }

  const storedSerp = await d.loadStoredSerp({
    terms,
    country: input.country,
    language: input.language,
    userId,
  });

  const freeSeedEstimate = input.mode === "free_ai" && trendsEvidence.analysis.state === "ok" && Number(trendsEvidence.analysis.average) > 0
    ? estimateSearchVolume([{
        metricKind: "interest_index",
        value: trendsEvidence.analysis.average,
        source: "third_party",
        provider: "google_trends",
        capturedAt: new Date(),
      }])
    : null;

  const rows = terms.map((termValue, index) => {
    const suggestion = suggestions.find((entry) => entry.keyword === termValue) || null;
    const isSeed = index === 0;
    const internalIntent = classifyIntent(termValue);
    const aiIntent = intentMap.get(termValue) || null;
    const intent = aiIntent
      ? { label: aiIntent.intent, confidence: aiIntent.confidence, source: "ai" }
      : { label: internalIntent.label, confidence: internalIntent.confidence, source: "internal_rules" };
    const serpRows = isSeed && serpEvidence.rows.length > 0 ? serpEvidence.rows : storedSerp.get(termValue) || [];
    const difficulty = scoreSeoCompetition({ term: termValue, serpResults: serpRows });
    const adsSummary = metricSummary(adsEvidence, termValue);
    const monthlySearchVolumes = adsSummary?.monthlySearchVolumes || null;
    const trend = trendInfoFor({
      isSeed,
      mode: input.mode,
      trends: trendsEvidence,
      monthlySearchVolumes,
    });
    const volumeEstimate = isSeed ? freeSeedEstimate : null;
    const dataSources = buildDataSources({
      isSeed,
      generation,
      trends: trendsEvidence,
      serpRows,
      serpProvider: isSeed ? serpEvidence.provider : "stored",
      adsSummary,
      difficulty,
      volumeEstimate,
      storedSerp: !isSeed || serpEvidence.rows.length === 0,
    });

    return {
      keyword: termValue,
      isSeed,
      researchMode: input.mode,
      intent: intent.label,
      intentLabel: INTENT_LABELS[intent.label] || intent.label,
      intentConfidence: intent.confidence,
      intentSource: intent.source,
      seoDifficulty: difficulty.score,
      seoDifficultyLabel: difficulty.label,
      seoDifficultyKey: difficulty.labelKey,
      seoConfidence: difficulty.confidence,
      seoDifficultyState: difficulty.state,
      seoDifficultyNote: difficulty.note || null,
      seoMethodology: difficulty.methodology || null,
      searchVolume: numericOrNull(adsSummary?.searchVolume?.value),
      searchVolumeSource: adsSummary?.searchVolume
        ? adsSummary.searchVolume.source === "verified" ? "Google Ads (verified)" : "Third-party provider"
        : volumeEstimate?.state === "estimated"
          ? "Google Trends estimate (very low confidence)"
          : null,
      searchVolumeVerified: Boolean(adsSummary?.searchVolume && adsSummary.searchVolume.source === "verified"),
      volumeEstimate,
      competition: adsSummary?.competition?.value ?? null,
      competitionIndex: numericOrNull(adsSummary?.competitionIndex?.value),
      bidLow: numericOrNull(adsSummary?.bidLow?.value),
      bidHigh: numericOrNull(adsSummary?.bidHigh?.value),
      cpc: numericOrNull(adsSummary?.bidHigh?.value ?? adsSummary?.bidLow?.value),
      cpcNote: adsSummary?.bidHigh || adsSummary?.bidLow ? "Top-of-page bid range in the Google Ads account currency" : null,
      trendDirection: trend.direction,
      trendChangePct: trend.changePct,
      trendSource: trend.source,
      trendRelative: trend.relative,
      trendState: trend.state,
      trendConfidence: trend.confidence,
      trendSampleSize: trend.sampleSize,
      trendSeasonality: trend.seasonality,
      trendNotice: trend.notice,
      aiProvider: generation.state === "ai" ? generation.provider : "internal_rules",
      aiModel: generation.state === "ai" ? generation.model : null,
      generationSource: generation.state === "ai" ? "ai" : "internal_rules",
      rationale: suggestion?.rationale || (isSeed ? "Seed keyword supplied by the user." : ""),
      suggestionType: suggestion?.type || (isSeed ? "seed" : null),
      dataSources,
    };
  });

  const seedRow = rows[0];
  const safePersist = async (metricKind, payload, source = "internal") => {
    try {
      await d.persistMetric(seedKeyword.id, metricKind, payload, source);
    } catch {
      // Metrics are provenance, not a reason to fail a successful run.
    }
  };
  if (seedRow?.seoDifficulty !== null && seedRow?.seoDifficulty !== undefined) {
    await safePersist("difficulty_score", {
      value: seedRow.seoDifficulty,
      raw: {
        state: seedRow.seoDifficultyState,
        factors: null,
        note: seedRow.seoDifficultyNote,
        methodology: seedRow.seoMethodology,
        computedBy: "hybrid_research",
        mode: input.mode,
      },
    });
  }
  await safePersist("intent", {
    textValue: seedRow.intent,
    confidence: seedRow.intentConfidence,
    raw: { source: seedRow.intentSource, mode: input.mode },
  });
  if (seedRow.trendState === "ok") {
    await safePersist("trend_direction", {
      textValue: seedRow.trendDirection,
      raw: {
        changePct: seedRow.trendChangePct,
        source: seedRow.trendSource,
        relative: seedRow.trendRelative,
        sampleSize: seedRow.trendSampleSize,
        confidence: seedRow.trendConfidence,
      },
    });
  }
  if (freeSeedEstimate?.state === "estimated") {
    await safePersist("interest_index", {
      value: trendsEvidence.analysis.average,
      confidence: "very_low",
      raw: {
        relative: true,
        source: "google_trends",
        sampleSize: trendsEvidence.analysis.sampleSize,
        note: "Relative interest 0–100, not search volume.",
      },
    }, "third_party");
  }

  const warnings = [];
  if (generation.state !== "ai") warnings.push("AI generation was unavailable; suggestions came from the internal rules engine.");
  if (generation.state === "ai" && generation.fallbackUsed) warnings.push(`Automatic fallback was used: ${generation.providerLabel} generated the result.`);
  if (serpEvidence.state !== "ok") warnings.push("Organic SERP data was unavailable, so SEO difficulty may be Not analyzed.");
  if (trendsEvidence.state !== "ok") warnings.push("Google Trends data was unavailable; trend direction is shown only where Google Ads history exists.");
  if (input.mode === "google_data" && adsEvidence.state !== "ok") warnings.push("Google Ads metrics were unavailable; search volume and advertising competition are shown as unavailable.");

  const dataSources = [...new Set(rows.flatMap((row) => row.dataSources))];
  const payload = {
    mode: input.mode,
    modeLabel: RESEARCH_MODES[input.mode].label,
    term: input.term,
    country: input.country,
    language: input.language,
    keywords: rows,
    clusters,
    topics,
    relatedQueries: trendsEvidence.related,
    trends: {
      state: trendsEvidence.state,
      provider: trendsEvidence.provider,
      cached: trendsEvidence.cached,
      analysis: trendsEvidence.analysis,
      series: trendsEvidence.series.slice(0, 240),
      errors: trendsEvidence.errors,
    },
    contentAnalysis,
    providers: {
      ai: {
        mode: effectiveMode,
        plan,
        state: generation.state,
        provider: generation.provider,
        providerLabel: generation.providerLabel || (generation.provider ? AI_PROVIDER_LABELS[generation.provider] : null),
        model: generation.model,
        cached: generation.cached,
        fallbackUsed: generation.fallbackUsed,
        error: generation.error,
        attempts: generation.attempts,
        tasks: {
          generation: { provider: generation.provider || "internal_rules", model: generation.model, cached: generation.cached, fallbackUsed: generation.fallbackUsed, error: generation.error },
          intent: intentProvenance,
          clustering: clusteringProvenance,
          contentAnalysis: contentProvenance,
        },
      },
      serp: {
        state: serpEvidence.state,
        provider: serpEvidence.provider,
        sourceLabel: serpEvidence.sourceLabel,
        capturedAt: serpEvidence.capturedAt,
        cached: serpEvidence.cached,
        error: serpEvidence.error || null,
      },
      trends: {
        state: trendsEvidence.state,
        provider: trendsEvidence.provider,
        cached: trendsEvidence.cached,
        errors: trendsEvidence.errors,
        interestState: trendsEvidence.interestState,
        relatedState: trendsEvidence.relatedState,
      },
      googleAds: {
        state: adsEvidence.state,
        status: adsEvidence.providerStatus,
        missing: adsEvidence.missing || null,
        error: adsEvidence.error || null,
      },
    },
    dataSources,
    notices: [
      RESEARCH_NOTICES.ai,
      RESEARCH_NOTICES.seo,
      RESEARCH_NOTICES.trends,
      ...(input.mode === "google_data" ? [RESEARCH_NOTICES.ads] : []),
      ...(freeSeedEstimate?.state === "estimated" ? [RESEARCH_NOTICES.estimate] : []),
      RESEARCH_NOTICES.missing,
    ],
    warnings,
    limited: warnings.length > 0,
    generatedAt: new Date().toISOString(),
    cached: false,
  };

  let run = null;
  try {
    run = await d.createResearchRun({
      data: {
        userId,
        mode: input.mode,
        term: input.term,
        country: input.country,
        language: input.language,
        status: "completed",
        aiProvider: generation.provider,
        aiModel: generation.model,
        aiFallback: Boolean(generation.state === "ai" && generation.fallbackUsed),
        dataSources: toPlainJson(dataSources),
        result: toPlainJson(payload),
      },
    });
  } catch (error) {
    payload.persistenceWarning = "The research result was returned but could not be saved to your history.";
  }
  if (run?.id) payload.runId = run.id;

  if (deps.cacheResearch !== false && !payload.persistenceWarning) {
    await d.writeCache(cacheKey, "research", toPlainJson(payload), researchCacheTtlMs(env)).catch(() => null);
  }
  return payload;
}

export async function listResearchRuns({ userId, limit = 20, offset = 0 } = {}) {
  if (!userId) throw new Error("Sign in to view research history.");
  const take = clampNumber(limit, 20, 1, 100);
  const skip = clampNumber(offset, 0, 0, Number.MAX_SAFE_INTEGER);
  const where = { userId };
  const [runs, total] = await Promise.all([
    prisma.researchRun.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take,
      skip,
      select: {
        id: true,
        mode: true,
        term: true,
        country: true,
        language: true,
        status: true,
        aiProvider: true,
        aiModel: true,
        aiFallback: true,
        dataSources: true,
        createdAt: true,
      },
    }),
    prisma.researchRun.count({ where }),
  ]);
  return {
    runs,
    pagination: { total, limit: take, offset: skip, hasMore: skip + runs.length < total },
  };
}

export async function getResearchRun({ id, userId } = {}) {
  if (!userId) throw new Error("Sign in to view research history.");
  if (!String(id || "").trim()) throw new Error("Provide a research run id.");
  const run = await prisma.researchRun.findFirst({ where: { id: String(id), userId } });
  if (!run) throw new Error("Research run not found.");
  return { run };
}

export { modelForProvider, aiCacheTtlMs, AI_TASKS };
