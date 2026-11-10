import { collectAutocomplete, isAutocompleteMode } from "./googleAutocomplete";
import { collectTrends } from "./googleTrends";
import { generateLocalCombinations } from "./combinations";

export const PROVIDER_LABELS = {
  google_autocomplete: "Google Autocomplete",
  google_trends: "Google Trends related queries",
  local_combinations: "Local keyword combinations",
};

export const AUTOCOMPLETE_MODES = ["related", "questions", "alphabet"];

export function listProviderIds() {
  return Object.keys(PROVIDER_LABELS);
}

export function getProvider(id) {
  return PROVIDER_LABELS[id] ? { id, label: PROVIDER_LABELS[id] } : null;
}

function splitModes(requestedModes) {
  const modes = requestedModes.filter((mode) => AUTOCOMPLETE_MODES.includes(mode));
  return modes.length > 0 ? modes : ["related"];
}

export async function collectFromProvider(providerId, { seed, country, language, modes }) {
  if (providerId === "google_autocomplete") {
    return collectAutocomplete({ seed, country, language, modes: splitModes(modes) });
  }
  if (providerId === "google_trends") {
    return collectTrends({ seed, country, language });
  }
  if (providerId === "local_combinations") {
    const terms = generateLocalCombinations(seed);
    return { ok: true, status: 200, terms };
  }
  return { ok: false, status: 0, terms: [], error: "unknown provider" };
}

export { isAutocompleteMode };
