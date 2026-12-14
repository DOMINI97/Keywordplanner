import { z } from "zod";
import { trimText } from "./shared";

export const contentAnalysisSchema = z.object({
  summary: z.string().min(2).max(1200),
  relevance: z
    .array(
      z.object({
        url: z.string().max(500).optional().default(""),
        score: z.number().min(0).max(100).nullable().optional().default(null),
        note: z.string().max(300).optional().default(""),
      }),
    )
    .max(20)
    .optional()
    .default([]),
  contentGaps: z.array(z.string().max(300)).max(20).optional().default([]),
});

export function buildContentAnalysisPrompt({ term, serpResults = [] } = {}) {
  const system = [
    "You analyze the top organic search results for an SEO content brief.",
    "Return ONLY valid JSON. Do not include Markdown or commentary.",
    "Judge only the titles, URLs and snippets provided. Do not invent backlinks, authority, rankings, search volume or traffic.",
    "A relevance score is 0-100 for how well the page appears to answer the keyword; use null when the snippet is insufficient.",
  ].join(" ");

  const evidence = serpResults.slice(0, 10).map((row) => ({
    rank: row.rank ?? null,
    url: row.url || "",
    title: trimText(row.title, 300),
    snippet: trimText(row.snippet, 500),
  }));

  const prompt = [
    `Keyword: ${JSON.stringify(term)}`,
    `Top organic results: ${JSON.stringify(evidence)}`,
    "JSON shape:",
    JSON.stringify({
      summary: "short assessment",
      relevance: [{ url: "https://example.com", score: 70, note: "short reason" }],
      contentGaps: ["topic that is missing from the current results"],
    }),
  ].join("\n");

  return { system, prompt, task: "content-analysis" };
}

export function sanitizeContentAnalysis(data) {
  const summary = trimText(data?.summary, 1200);
  if (summary.length < 2) return null;
  return {
    summary,
    relevance: (data?.relevance || [])
      .slice(0, 20)
      .map((entry) => ({
        url: trimText(entry?.url, 500),
        score: Number.isFinite(Number(entry?.score)) ? Math.max(0, Math.min(100, Math.round(Number(entry.score)))) : null,
        note: trimText(entry?.note, 300),
      })),
    contentGaps: [...new Set((data?.contentGaps || []).map((gap) => trimText(gap, 300)).filter(Boolean))].slice(0, 20),
    source: "ai",
  };
}
