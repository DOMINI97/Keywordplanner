export const SOURCE_LABELS = {
  verified: "Verified source metric",
  third_party: "Third-party estimate",
  internal: "Internally calculated metric",
  sample: "Demo or sample data",
};

export const SERP_SOURCE_LABELS = {
  external_provider: "Live SERP data (external provider)",
  dataforseo: "Live Google SERP data (DataForSEO)",
  gsc: "Google Search Console (authorized property)",
  imported: "Imported SERP data",
  user_supplied: "User-supplied URLs",
};

export function labelSerpSource(source) {
  return SERP_SOURCE_LABELS[source] || "Unclassified SERP data";
}

export function labelSource(source) {
  return SOURCE_LABELS[source] || "Unclassified metric";
}

export function assertNotPresentedAsGoogleVolume(metric) {
  if (!metric) return true;
  const looksLikeVolume = metric.metricKind === "search_volume";
  const claimsGoogle = metric.source === "verified" && metric.provider === "google_ads";
  if (looksLikeVolume && metric.source !== "verified") return true;
  if (looksLikeVolume && claimsGoogle && !metric.credentialed) {
    throw new Error("Google search volume requires configured Ads credentials.");
  }
  return true;
}
