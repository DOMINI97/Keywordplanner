import { classifyIntent } from "./intent";

// Long-tail analysis: specific, lower-volume phrases with clear intent.
// When volume data exists the comparison uses real numbers; otherwise the
// lower-volume flag stays null instead of being guessed.

const SPECIFIC_MODIFIERS = [
  "for", "with", "without", "under", "over", "near me", "vs", "by", "per",
  "step by step", "at home", "for beginners", "in pakistan", "in india", "2025", "2026",
];

export function analyzeLongtail(term, { searchVolume, headVolume } = {}) {
  const normalized = String(term || "").toLowerCase().trim();
  const tokens = normalized.split(/\s+/).filter(Boolean);
  const tokenCount = tokens.length;
  const modifiers = SPECIFIC_MODIFIERS.filter((modifier) => (modifier.includes(" ") ? normalized.includes(modifier) : tokens.includes(modifier)));
  const intent = classifyIntent(term);

  let specificity = (tokenCount - 1) * 20;
  if (modifiers.length > 0) specificity += 20;
  if (intent.label !== "unclassified") specificity += 20;
  specificity = Math.min(100, specificity);

  let lowerVolume = null;
  if (Number.isFinite(Number(searchVolume)) && Number.isFinite(Number(headVolume))) {
    lowerVolume = Number(searchVolume) < Number(headVolume);
  }

  return {
    term: normalized,
    tokenCount,
    modifiers,
    specificity,
    intent: intent.label,
    isLongtail: tokenCount >= 3 && specificity >= 40 && intent.label !== "navigational",
    hasVolumeData: Number.isFinite(Number(searchVolume)),
    lowerVolume,
  };
}
