import { z } from "zod";
import {
  AI_INTENT_VALUES,
  AI_KEYWORD_TYPES,
  isUsableKeyword,
  normalizeAiKeyword,
  trimText,
} from "./shared";

export const keywordGenerationSchema = z.object({
  keywords: z
    .array(
      z.object({
        keyword: z.string().min(2).max(120),
        type: z.enum(AI_KEYWORD_TYPES).optional().default("related"),
        intent: z.enum(AI_INTENT_VALUES).optional().default("unclassified"),
        rationale: z.string().max(300).optional().default(""),
      }),
    )
    .min(1)
    .max(50),
  topics: z
    .array(
      z.object({
        name: z.string().min(2).max(120),
        keywords: z.array(z.string().max(120)).max(30).optional().default([]),
      }),
    )
    .max(10)
    .optional()
    .default([]),
});

export function buildKeywordGenerationPrompt({ seed, country, language, maxKeywords = 20, existingTerms = [] }) {
  const system = [
    "You are a keyword research assistant for an SEO tool.",
    "Return ONLY valid JSON matching the requested shape. Do not include Markdown.",
    "Generate plausible search phrases that real users might type. Do not invent search volumes, CPC values, competition scores, rankings, backlinks or domain authority.",
    "Every keyword must be relevant to the seed and written in the requested language.",
    "Use types: related, long_tail, question, comparison, local.",
    "Use intents: informational, navigational, commercial, transactional, unclassified.",
    "Prefer specific, useful long-tail and question variants over generic repetition.",
  ].join(" ");

  const prompt = [
    `Seed keyword: ${JSON.stringify(seed)}`,
    `Market: ${country}`,
    `Language code: ${language}`,
    `Return at most ${Math.max(1, Math.min(50, Number(maxKeywords) || 20))} keywords.`,
    existingTerms.length > 0 ? `Avoid these existing terms: ${JSON.stringify(existingTerms.slice(0, 40))}` : "",
    "JSON shape:",
    JSON.stringify({
      keywords: [
        { keyword: "example phrase", type: "long_tail", intent: "commercial", rationale: "short reason" },
      ],
      topics: [{ name: "topic name", keywords: ["example phrase"] }],
    }),
    "The keyword field must contain the search phrase only, not a sentence.",
  ]
    .filter(Boolean)
    .join("\n");

  return { system, prompt, task: "keyword-generation" };
}

export function sanitizeKeywordGeneration(data, { seed, maxKeywords = 20 } = {}) {
  const seedClean = normalizeAiKeyword(seed);
  const seen = new Set([seedClean]);
  const keywords = [];
  for (const entry of data?.keywords || []) {
    const keyword = normalizeAiKeyword(entry?.keyword);
    if (!isUsableKeyword(keyword) || seen.has(keyword)) continue;
    seen.add(keyword);
    keywords.push({
      keyword,
      type: AI_KEYWORD_TYPES.includes(entry?.type) ? entry.type : "related",
      intent: AI_INTENT_VALUES.includes(entry?.intent) ? entry.intent : "unclassified",
      rationale: trimText(entry?.rationale, 300),
      source: "ai",
    });
    if (keywords.length >= maxKeywords) break;
  }

  const topics = [];
  for (const entry of data?.topics || []) {
    const name = trimText(entry?.name, 120);
    if (name.length < 2) continue;
    const topicKeywords = [...new Set((entry?.keywords || []).map(normalizeAiKeyword).filter(isUsableKeyword))].slice(0, 30);
    topics.push({ name, keywords: topicKeywords });
    if (topics.length >= 10) break;
  }

  return { keywords, topics };
}
