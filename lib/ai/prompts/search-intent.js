import { z } from "zod";
import { AI_INTENT_VALUES, normalizeAiKeyword, trimText } from "./shared";

export const searchIntentSchema = z.object({
  results: z
    .array(
      z.object({
        keyword: z.string().min(2).max(120),
        intent: z.enum(AI_INTENT_VALUES),
        confidence: z.enum(["low", "medium", "high"]).optional().default("medium"),
        rationale: z.string().max(300).optional().default(""),
      }),
    )
    .min(1)
    .max(50),
});

export function buildSearchIntentPrompt({ terms = [] } = {}) {
  const system = [
    "You classify the likely search intent of keyword phrases for an SEO tool.",
    "Return ONLY valid JSON. Do not include Markdown or commentary.",
    "Allowed intents: informational, navigational, commercial, transactional, unclassified.",
    "Classify the phrase as typed, not the product category. If there is no clear signal, use unclassified.",
  ].join(" ");

  const prompt = [
    "Classify every keyword below exactly once.",
    `Keywords: ${JSON.stringify(terms.slice(0, 50))}`,
    "JSON shape:",
    JSON.stringify({
      results: [
        { keyword: "example phrase", intent: "commercial", confidence: "medium", rationale: "short reason" },
      ],
    }),
  ].join("\n");

  return { system, prompt, task: "search-intent" };
}

export function sanitizeSearchIntent(data, { terms = [] } = {}) {
  const allowed = new Set(terms.map(normalizeAiKeyword));
  const byTerm = new Map();
  for (const entry of data?.results || []) {
    const keyword = normalizeAiKeyword(entry?.keyword);
    if (!allowed.has(keyword) || byTerm.has(keyword)) continue;
    if (!AI_INTENT_VALUES.includes(entry?.intent)) continue;
    byTerm.set(keyword, {
      intent: entry.intent,
      confidence: ["low", "medium", "high"].includes(entry?.confidence) ? entry.confidence : "medium",
      rationale: trimText(entry?.rationale, 300),
      source: "ai",
    });
  }
  return byTerm;
}
