// Shared vocabulary for AI prompts and response schemas. Keeping the allowed
// labels in one place means the prompt, the Zod schema and the UI cannot drift.

export const AI_INTENT_VALUES = [
  "informational",
  "navigational",
  "commercial",
  "transactional",
  "unclassified",
];

export const AI_KEYWORD_TYPES = [
  "related",
  "long_tail",
  "question",
  "comparison",
  "local",
];

export function normalizeAiKeyword(value) {
  return String(value || "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

export function isUsableKeyword(value) {
  const clean = normalizeAiKeyword(value);
  return clean.length >= 2 && clean.length <= 120;
}

export function trimText(value, max = 300) {
  return String(value || "").trim().slice(0, max);
}
