// SEO competition wrapper. The scoring model itself lives in
// lib/intelligence/difficulty.js so the Explorer, Intelligence module and the
// hybrid orchestrator always use the same weights and the same honesty rules.

import {
  SEO_DIFFICULTY_WEIGHTS,
  SEO_METHODOLOGY,
  calculateDifficulty,
  classifySeoDifficulty,
} from "../intelligence/difficulty";

export { SEO_DIFFICULTY_WEIGHTS, SEO_METHODOLOGY, classifySeoDifficulty };

export function scoreSeoCompetition({ term, serpResults = [], backlinks, authority } = {}) {
  const result = calculateDifficulty(term, {
    serpResults: Array.isArray(serpResults) ? serpResults : [],
    ...(backlinks ? { backlinks } : {}),
    ...(authority ? { authority } : {}),
  });
  return {
    ...result,
    family: "organic_seo",
    isEstimate: true,
    notGoogleAdsCompetition: true,
  };
}
