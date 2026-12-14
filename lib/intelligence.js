import { prisma } from "./db";
import { normalizeTerm, upsertKeywordRecord } from "./keywords";
import { isKnownMarket } from "./markets";
import { isKnownLanguage } from "./languages";
import { summarizeTermMetrics, validateMetricsRequest } from "./metrics";
import { classifyIntent, INTENT_LABELS } from "./intelligence/intent";
import { calculateDifficulty } from "./intelligence/difficulty";
import { calculateOpportunity, DEFAULT_OPPORTUNITY_WEIGHTS } from "./intelligence/opportunity";
import { analyzeLongtail } from "./intelligence/longtail";
import { estimateSearchVolume, ESTIMATE_NOTICE } from "./estimate";

export const INTELLIGENCE_NOTICE =
  "Intent classification is an internal, transparent rules engine. Difficulty uses stored SERP results and never invents backlink data. Opportunity scores use verified metrics when available; without them, demand falls back to a clearly-labelled low-confidence Trends calibration estimate, or is reported missing.";

// Append-only: every analysis run records a new internal metric row so the
// keyword's research history is never rewritten. Readers take the most recent
// row per metric kind.
export async function persistInternalMetric(keywordId, metricKind, payload, source = "internal") {
  await prisma.keywordMetric.create({
    data: {
      keywordId,
      source,
      metricKind,
      value: payload.value ?? null,
      textValue: payload.textValue ?? null,
      confidence: payload.confidence ?? null,
      raw: payload.raw ?? undefined,
      capturedAt: new Date(),
    },
  });
}

export async function analyzeKeywords({ terms, country, language, weights, userId }) {
  const validation = validateMetricsRequest({ terms, country, language });
  if (validation.error) throw new Error(validation.error);
  const cleanTerms = [...new Set(validation.terms.map((term) => term))];
  if (cleanTerms.length === 0) {
    throw new Error("Provide valid keywords between 2 and 120 characters.");
  }

  const keywords = [];
  for (const term of cleanTerms) {
    keywords.push(await upsertKeywordRecord({ term, country, language, userId }));
  }
  const keywordIds = keywords.map((keyword) => keyword.id);

  const [metricRows, serpRows] = await Promise.all([
    prisma.keywordMetric.findMany({ where: { keywordId: { in: keywordIds } }, orderBy: { capturedAt: "desc" } }),
    prisma.serpResult.findMany({ where: { keywordId: { in: keywordIds } }, orderBy: { rank: "asc" } }),
  ]);

  const results = [];
  for (const keyword of keywords) {
    const keywordRows = metricRows.filter((row) => row.keywordId === keyword.id);
    const metrics = summarizeTermMetrics(keywordRows);
    const intent = classifyIntent(keyword.term);
    const difficulty = calculateDifficulty(keyword.term, {
      serpResults: serpRows.filter((row) => row.keywordId === keyword.id),
    });
    // Volume estimate: only used when no verified volume exists; it carries
    // its provenance (inputs, methodology, confidence) from lib/estimate.js.
    const volumeEstimate = metrics.searchVolume ? null : estimateSearchVolume(keywordRows);
    const opportunity = calculateOpportunity(
      {
        searchVolume: metrics.searchVolume?.value,
        competition: metrics.competition?.value,
        competitionIndex: metrics.competitionIndex?.value,
        intent: intent.label,
        volumeEstimate,
      },
      { weights: { ...DEFAULT_OPPORTUNITY_WEIGHTS, ...(weights || {}) } },
    );
    const longtail = analyzeLongtail(keyword.term, { searchVolume: metrics.searchVolume?.value });

    await persistInternalMetric(keyword.id, "intent", {
      textValue: intent.label,
      confidence: intent.confidence,
      raw: { matchedRules: intent.matchedRules, labelHuman: INTENT_LABELS[intent.label] },
    });
    if (opportunity.state === "ok" || opportunity.state === "estimated") {
      await persistInternalMetric(keyword.id, "opportunity_score", {
        value: opportunity.score,
        raw: { breakdown: opportunity.breakdown, explanations: opportunity.explanations, state: opportunity.state, estimateSource: opportunity.estimateSource ?? null },
      });
    }
    if (volumeEstimate?.state === "estimated") {
      await persistInternalMetric(keyword.id, "volume_estimate", {
        value: volumeEstimate.midpoint,
        raw: {
          range: volumeEstimate.range,
          confidence: volumeEstimate.confidence,
          methodology: volumeEstimate.methodology,
          inputs: volumeEstimate.inputs,
          estimatedAt: volumeEstimate.estimatedAt,
          notice: ESTIMATE_NOTICE,
        },
      });
    }
    if (difficulty.state !== "insufficient_data") {
      await persistInternalMetric(keyword.id, "difficulty_score", {
        value: difficulty.score,
        raw: {
          state: difficulty.state,
          factors: difficulty.factors ?? null,
          note: difficulty.note ?? null,
          thirdPartyDifficulty: metrics.keywordDifficulty
            ? { score: Number(metrics.keywordDifficulty.value), source: metrics.keywordDifficulty.source, updatedAt: metrics.keywordDifficulty.updatedAt ? new Date(metrics.keywordDifficulty.updatedAt).toISOString() : null, provider: "DataForSEO Labs" }
            : null,
        },
      });
    }

    results.push({
      term: keyword.term,
      country,
      language,
      intent: { label: intent.label, labelHuman: INTENT_LABELS[intent.label], confidence: intent.confidence, matchedRules: intent.matchedRules },
      difficulty,
      thirdPartyDifficulty: metrics.keywordDifficulty
        ? {
            score: Number(metrics.keywordDifficulty.value),
            source: metrics.keywordDifficulty.source,
            provider: "DataForSEO Labs",
            updatedAt: metrics.keywordDifficulty.updatedAt,
            note: "Third-party keyword difficulty (0-100) from DataForSEO Labs; kept separate from the internal SEO estimate.",
          }
        : null,
      opportunity,
      longtail,
      volume: metrics.searchVolume?.value ?? null,
      volumeSource: metrics.searchVolume?.source ?? null,
      volumeEstimate,
    });
  }

  return { country, language, keywords: results, notice: INTELLIGENCE_NOTICE };
}
