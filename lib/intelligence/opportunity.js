// Configurable opportunity score (0-100) built from available data only.
// Requires real search-volume metrics; missing inputs produce an
// insufficient-data state, never a fabricated score.

export const DEFAULT_OPPORTUNITY_WEIGHTS = {
  volume: 0.5,
  competition: 0.3,
  intent: 0.2,
};

const COMPETITION_LEVEL_POINTS = { LOW: 85, MEDIUM: 50, HIGH: 20 };
const INTENT_POINTS = {
  transactional: 90,
  commercial: 75,
  informational: 55,
  unclassified: 40,
  navigational: 10,
};

export function volumePoints(searchVolume) {
  if (!Number.isFinite(searchVolume) || searchVolume <= 0) return 0;
  return Math.min(100, (Math.log10(1 + searchVolume) / Math.log10(1 + 100000)) * 100);
}

export function competitionPoints({ competition, competitionIndex } = {}) {
  if (Number.isFinite(competitionIndex)) return Math.max(0, 100 - competitionIndex);
  if (competition && COMPETITION_LEVEL_POINTS[competition.toUpperCase()]) {
    return COMPETITION_LEVEL_POINTS[competition.toUpperCase()];
  }
  return null;
}

export function intentPoints(intentLabel) {
  return INTENT_POINTS[intentLabel] ?? null;
}

export function calculateOpportunity({ searchVolume, competition, competitionIndex, intent, volumeEstimate }, { weights = DEFAULT_OPPORTUNITY_WEIGHTS, volumeCeiling = 100000 } = {}) {
  const hasVerifiedVolume = Number.isFinite(Number(searchVolume)) && Number(searchVolume) > 0;
  const estimate = volumeEstimate && volumeEstimate.state === "estimated" && Number.isFinite(volumeEstimate.midpoint) ? volumeEstimate : null;

  if (!hasVerifiedVolume && !estimate) {
    return {
      state: "insufficient_data",
      score: null,
      missing: ["search_volume"],
      message: "Opportunity scoring needs real search-volume data from a configured provider, or a stored Google Trends interest estimate. KeywordLab does not guess.",
    };
  }

  // Estimated demand is scored from the calibration-band midpoint, always
  // labelled as an estimate with its confidence — never as verified volume.
  const volumeValue = hasVerifiedVolume ? Number(searchVolume) : estimate.midpoint;
  const volumeIsEstimate = !hasVerifiedVolume;

  const usedWeights = { ...DEFAULT_OPPORTUNITY_WEIGHTS, ...weights };
  const parts = {
    volume: { points: volumePoints(volumeValue, volumeCeiling) },
    competition: { points: competitionPoints({ competition, competitionIndex }) },
    intent: { points: intentPoints(intent) },
  };

  const available = Object.entries(parts).filter(([, part]) => part.points !== null && part.points !== undefined);
  const totalWeight = available.reduce((sum, [key]) => sum + usedWeights[key], 0);
  if (totalWeight === 0) {
    return { state: "insufficient_data", score: null, missing: ["competition", "intent"], message: "No competition or intent data available to weight." };
  }

  const breakdown = {};
  let score = 0;
  for (const [key, part] of available) {
    const contribution = (usedWeights[key] / totalWeight) * part.points;
    breakdown[key] = { weight: usedWeights[key] / totalWeight, points: Math.round(part.points * 10) / 10, contribution: Math.round(contribution * 10) / 10 };
    score += contribution;
  }

  const explanations = [];
  if (volumeIsEstimate) {
    explanations.push(`Demand is an ESTIMATE: the ${estimate.range.min}–${estimate.range.max}/month calibration band (midpoint ${estimate.midpoint}, ${estimate.confidence} confidence) contributed ${breakdown.volume.contribution} points (log scale). This is not verified volume.`);
  } else {
    explanations.push(`Volume contributed ${breakdown.volume.contribution} points from ${searchVolume} monthly searches (log scale).`);
  }
  if (breakdown.competition) {
    explanations.push(`Competition contributed ${breakdown.competition.contribution} points${competitionIndex !== undefined && competitionIndex !== null ? ` (competition index ${competitionIndex} inverted)` : ` (level ${competition})`}.`);
  } else {
    explanations.push("Competition data unavailable; its weight was redistributed.");
  }
  if (breakdown.intent) {
    explanations.push(`Intent "${intent}" contributed ${breakdown.intent.contribution} points.`);
  } else {
    explanations.push("Intent was unclassified; its weight was redistributed.");
  }

  return {
    state: volumeIsEstimate ? "estimated" : "ok",
    score: Math.round(score),
    breakdown,
    explanations,
    ...(volumeIsEstimate ? { estimateSource: "google_trends_calibration", estimateConfidence: estimate.confidence } : {}),
  };
}
