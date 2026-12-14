import { z } from "zod";
import { AI_INTENT_VALUES, normalizeAiKeyword, trimText } from "./shared";

export const keywordClusteringSchema = z.object({
  clusters: z
    .array(
      z.object({
        name: z.string().min(2).max(120),
        intent: z.enum(AI_INTENT_VALUES).optional().default("unclassified"),
        keywords: z.array(z.string().min(2).max(120)).min(1).max(50),
        rationale: z.string().max(300).optional().default(""),
      }),
    )
    .min(1)
    .max(20),
});

export function buildKeywordClusteringPrompt({ terms = [] } = {}) {
  const system = [
    "You group keyword phrases into small, distinct topical clusters for an SEO content plan.",
    "Return ONLY valid JSON. Do not include Markdown or commentary.",
    "Every input keyword must appear in exactly one cluster.",
    "Cluster names should be short human-readable topics, not a copy of one keyword.",
  ].join(" ");

  const prompt = [
    `Keywords: ${JSON.stringify(terms.slice(0, 60))}`,
    "JSON shape:",
    JSON.stringify({
      clusters: [
        {
          name: "buying guides",
          intent: "commercial",
          keywords: ["example phrase"],
          rationale: "short reason",
        },
      ],
    }),
  ].join("\n");

  return { system, prompt, task: "keyword-clustering" };
}

export function sanitizeKeywordClustering(data, { terms = [] } = {}) {
  const allowed = new Set(terms.map(normalizeAiKeyword));
  const assigned = new Set();
  const clusters = [];
  for (const entry of data?.clusters || []) {
    const name = trimText(entry?.name, 120);
    if (name.length < 2) continue;
    const keywords = [];
    for (const raw of entry?.keywords || []) {
      const keyword = normalizeAiKeyword(raw);
      if (!allowed.has(keyword) || assigned.has(keyword)) continue;
      assigned.add(keyword);
      keywords.push(keyword);
    }
    if (keywords.length === 0) continue;
    clusters.push({
      name,
      intent: AI_INTENT_VALUES.includes(entry?.intent) ? entry.intent : "unclassified",
      keywords,
      rationale: trimText(entry?.rationale, 300),
      source: "ai",
    });
    if (clusters.length >= 20) break;
  }
  return clusters;
}
