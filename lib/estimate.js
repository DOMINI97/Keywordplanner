// Search-volume estimation model (Phase 2, Principle 3).
//
// KeywordLab never displays an invented exact search volume. When no verified
// provider volume exists but Google Trends interest is stored, this module
// maps the relative 0–100 interest index onto a WIDE range of plausible
// monthly searches using a fixed, documented calibration. The estimate is
// explicitly labelled low-confidence, ships its provenance (the interest row
// it was derived from, with capturedAt), and never replaces verified volume.
//
// Methodology (documented, deterministic, no machine learning):
//   1. Take the freshest stored Google Trends interest index (0–100, a
//      RELATIVE popularity rank within the compared term set, never volume).
//   2. Look up the calibration band below. Bands are deliberately wide and
//      overlap, because relative interest cannot pin down absolute volume.
//   3. Report the band as the estimate range, its midpoint as a comparison
//      aid only, and confidence "very_low" always.
//   4. If interest is 0/absent, return "insufficient_data" — no guess.

import { metricIsFresh, METRICS_TTL_MS } from "./metrics";

export const ESTIMATE_NOTICE =
  "Volume estimate: derived from the stored Google Trends relative-interest index with a fixed calibration. Bands are wide, confidence is very low, and the range is for comparing relative demand only — it is not a verified monthly volume.";

// Wide, monotonic, overlapping calibration bands (monthly searches).
export const INTEREST_VOLUME_BANDS = [
  { maxInterest: 4, minVolume: 0, maxVolume: 100 },
  { maxInterest: 9, minVolume: 50, maxVolume: 500 },
  { maxInterest: 19, minVolume: 100, maxVolume: 2000 },
  { maxInterest: 34, minVolume: 500, maxVolume: 5000 },
  { maxInterest: 49, minVolume: 1000, maxVolume: 10000 },
  { maxInterest: 64, minVolume: 5000, maxVolume: 50000 },
  { maxInterest: 79, minVolume: 10000, maxVolume: 100000 },
  { maxInterest: 100, minVolume: 50000, maxVolume: 1000000 },
];

export function interestVolumeBand(interest) {
  const value = Number(interest);
  if (!Number.isFinite(value) || value <= 0) return null;
  return INTEREST_VOLUME_BANDS.find((band) => value <= band.maxInterest) ?? null;
}

export function estimateMethodology({ interest, band }) {
  return `Google Trends interest index ${interest} (0–100 relative rank) maps to the ${band.minVolume}–${band.maxVolume}/month calibration band. Relative interest cannot pin down absolute volume, so the band is wide and confidence is very low by design.`;
}

// rows: stored KeywordMetric rows for one keyword. Uses the freshest
// interest_index row as the single input; verified search_volume (if any) is
// reported so callers can prefer it.
export function estimateSearchVolume(rows, { now = Date.now() } = {}) {
  const candidates = (Array.isArray(rows) ? rows : []).filter((row) => row?.metricKind === "interest_index" && (row.value !== null || row.textValue !== null));
  if (candidates.length === 0) {
    return {
      state: "insufficient_data",
      message: "Search volume unavailable. No Google Trends interest is stored for this keyword, and KeywordLab does not guess.",
      range: null,
      midpoint: null,
      confidence: null,
      inputs: [],
    };
  }
  const freshest = [...candidates].sort((a, b) => new Date(b.capturedAt) - new Date(a.capturedAt))[0];
  const interest = Number(freshest.value ?? freshest.textValue);
  const band = interestVolumeBand(interest);
  if (!band) {
    return {
      state: "insufficient_data",
      message: "Search volume unavailable. The stored interest index is 0, which gives no usable demand signal.",
      range: null,
      midpoint: null,
      confidence: null,
      inputs: [],
    };
  }
  const stale = !metricIsFresh(freshest, now, METRICS_TTL_MS.google_trends);
  return {
    state: "estimated",
    range: { min: band.minVolume, max: band.maxVolume },
    midpoint: Math.round((band.minVolume + band.maxVolume) / 2),
    confidence: "very_low",
    methodology: estimateMethodology({ interest, band }),
    inputs: [
      {
        metricKind: "interest_index",
        provider: freshest.provider ?? "google_trends",
        source: freshest.source,
        value: interest,
        capturedAt: freshest.capturedAt,
        stale,
      },
    ],
    stale,
    estimatedAt: new Date(now).toISOString(),
    notice: ESTIMATE_NOTICE,
  };
}
