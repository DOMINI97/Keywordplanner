// Google Data Research evidence collector. Reuses the existing Google Ads
// metrics orchestrator (lib/metrics.js) so credentials, caching, TTLs, verified
// provenance and error mapping are not duplicated.

import { fetchTermMetrics } from "../metrics";

function providerEntry(providers, id) {
  return (Array.isArray(providers) ? providers : []).find((entry) => entry?.id === id) || null;
}

export async function collectGoogleAdsEvidence({
  terms,
  country,
  language,
  userId,
  metrics = fetchTermMetrics,
} = {}) {
  const cleanTerms = [...new Set((Array.isArray(terms) ? terms : []).map((term) => String(term || "").trim()).filter(Boolean))];
  if (cleanTerms.length === 0) {
    return {
      state: "not_requested",
      byTerm: new Map(),
      providerStatus: null,
      notice: "No terms were supplied for Google Ads metrics.",
    };
  }
  try {
    const response = await metrics({
      terms: cleanTerms,
      country,
      language,
      providers: ["google_ads"],
      userId,
    });
    const status = providerEntry(response?.providers, "google_ads");
    const state = status?.status === "ok" || status?.status === "cached"
      ? "ok"
      : status?.status === "not_configured"
        ? "not_configured"
        : status?.status === "failed"
          ? "failed"
          : "unknown";
    const byTerm = new Map();
    for (const row of response?.terms || []) {
      if (row?.term) byTerm.set(row.term, row);
    }
    return {
      state,
      byTerm,
      providerStatus: status,
      notice: response?.notice || null,
      error: status?.error || null,
      missing: status?.missingEnv || null,
    };
  } catch (error) {
    return {
      state: "failed",
      byTerm: new Map(),
      providerStatus: null,
      error: String(error?.message || "Google Ads metrics failed."),
      notice: "Google Ads metrics could not be retrieved. Search volume and advertising competition are unavailable, not estimated.",
    };
  }
}
