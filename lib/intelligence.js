import { prisma } from "./db";
import { normalizeTerm } from "./keywords";
import { isKnownMarket } from "./markets";
import { isKnownLanguage } from "./languages";
import { summarizeTermMetrics, validateMetricsRequest } from "./metrics";
import { classifyIntent, INTENT_LABELS } from "./intelligence/intent";
import { calculateDifficulty } from "./intelligence/difficulty";
import { calculateOpportunity, DEFAULT_OPPORTUNITY_WEIGHTS } from "./intelligence/opportunity";
import { analyzeLongtail } from "./intelligence/longtail";

export const INTELLIGENCE_NOTICE =
  "Intent classification is an internal, transparent rules engine. Difficulty uses stored SERP results and never invents backlink data. Opportunity scores use real metrics only; missing data is reported, not estimated.";

async function persistInternalMetric(keywordId, metricKind, payload) {
  await prisma.keywordMetric.deleteMany({
    where: { keywordId, metricKind, source: "internal" },
  });
  await prisma.keywordMetric.create({
    data: {
      keywordId,
      source: "internal",
      metricKind,
      value: payload.value ?? null,
      textValue: payload.textValue ?? null,
      confidence: payload.confidence ?? null,
      raw: payload.raw ?? undefined,
      capturedAt: new Date(),
    },
  });
}

export async function analyzeKeywords({ terms, country, language, weights }) {
  const validation = validateMetricsRequest({ terms, country, language });
  if (validation.error) throw new Error(validation.error);
  const cleanTerms = [...new Set(validation.terms.map((term) => term))];
  if (cleanTerms.length === 0) {
    throw new Error("Provide valid keywords between 2 and 120 characters.");
  }

  const keywords = [];
  for (const term of cleanTerms) {
    keywords.push(
      await prisma.keyword.upsert({
        where: { term_language_country: { term, language, country } },
        update: {},
        create: { term, language, country },
      }),
    );
  }
  const keywordIds = keywords.map((keyword) => keyword.id);

  const [metricRows, serpRows] = await Promise.all([
    prisma.keywordMetric.findMany({ where: { keywordId: { in: keywordIds } }, orderBy: { capturedAt: "desc" } }),
    prisma.serpResult.findMany({ where: { keywordId: { in: keywordIds } }, orderBy: { rank: "asc" } }),
  ]);

  const results = [];
  for (const keyword of keywords) {
    const metrics = summarizeTermMetrics(metricRows.filter((row) => row.keywordId === keyword.id));
    const intent = classifyIntent(keyword.term);
    const difficulty = calculateDifficulty(keyword.term, {
      serpResults: serpRows.filter((row) => row.keywordId === keyword.id),
    });
    const opportunity = calculateOpportunity(
      {
        searchVolume: metrics.searchVolume?.value,
        competition: metrics.competition?.value,
        competitionIndex: metrics.competitionIndex?.value,
        intent: intent.label,
      },
      { weights: { ...DEFAULT_OPPORTUNITY_WEIGHTS, ...(weights || {}) } },
    );
    const longtail = analyzeLongtail(keyword.term, { searchVolume: metrics.searchVolume?.value });

    await persistInternalMetric(keyword.id, "intent", {
      textValue: intent.label,
      confidence: intent.confidence,
      raw: { matchedRules: intent.matchedRules, labelHuman: INTENT_LABELS[intent.label] },
    });
    if (opportunity.state === "ok") {
      await persistInternalMetric(keyword.id, "opportunity_score", {
        value: opportunity.score,
        raw: { breakdown: opportunity.breakdown, explanations: opportunity.explanations },
      });
    }
    if (difficulty.state !== "insufficient_data") {
      await persistInternalMetric(keyword.id, "difficulty_score", {
        value: difficulty.score,
        raw: { state: difficulty.state, factors: difficulty.factors ?? null, note: difficulty.note ?? null },
      });
    }

    results.push({
      term: keyword.term,
      country,
      language,
      intent: { label: intent.label, labelHuman: INTENT_LABELS[intent.label], confidence: intent.confidence, matchedRules: intent.matchedRules },
      difficulty,
      opportunity,
      longtail,
      volume: metrics.searchVolume?.value ?? null,
      volumeSource: metrics.searchVolume?.source ?? null,
    });
  }

  return { country, language, keywords: results, notice: INTELLIGENCE_NOTICE };
}
