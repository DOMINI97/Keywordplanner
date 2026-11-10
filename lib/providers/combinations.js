export const MODIFIER_PREFIXES = [
  "best", "cheap", "affordable", "top", "free", "professional",
];
export const MODIFIER_SUFFIXES = [
  "buy", "price", "review", "reviews", "online", "guide", "near me",
  "for beginners", "comparison", "list", "free", "for sale", "vs competitors",
  "tips", "alternatives", "benefits", "checklist", "software", "services",
  "course", "examples", "brands", "under 1000", "near me open now",
];

export function generateLocalCombinations(seed) {
  const phrases = new Set();
  for (const prefix of MODIFIER_PREFIXES) phrases.add(`${prefix} ${seed}`);
  for (const suffix of MODIFIER_SUFFIXES) phrases.add(`${seed} ${suffix}`);
  for (const year of ["2025", "2026"]) phrases.add(`${seed} ${year}`);
  return [...phrases].map((term) => ({ term, kind: "long_tail" }));
}
