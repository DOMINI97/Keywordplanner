import { consumeProviderBudget, providerBudgetMessage } from "../providerBudget";

const DEFAULT_BASE = "https://suggestqueries.google.com/complete/search";

const AUTOCOMPLETE_MODES = ["related", "questions", "alphabet"];
export const QUESTION_PREFIXES = [
  "who", "what", "when", "where", "why", "how", "which",
  "whose", "will", "does", "can", "should", "is", "are",
];
export const ALPHABET_LETTERS = "abcdefghijklmnopqrstuvwxyz".split("");

const USER_AGENT = "KeywordLab/0.2 (local personal research tool; low-volume, cached)";

async function requestSuggestions(query, { country, language, baseUrl, timeoutMs }) {
  const budget = consumeProviderBudget("google_autocomplete");
  if (!budget.ok) {
    return { ok: false, status: 429, terms: [], error: providerBudgetMessage("google_autocomplete", budget) };
  }
  const url = `${baseUrl}?client=firefox&hl=${encodeURIComponent(language)}&gl=${encodeURIComponent(country)}&q=${encodeURIComponent(query)}`;
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "User-Agent": USER_AGENT },
    });
    if (!response.ok) {
      return { ok: false, status: response.status, terms: [], error: `HTTP ${response.status}` };
    }
    const body = await response.json();
    const terms = Array.isArray(body?.[1]) ? body[1].map((entry) => String(entry)) : [];
    return { ok: true, status: response.status, terms };
  } catch (error) {
    const reason = error?.name === "TimeoutError" || error?.name === "AbortError" ? "timeout" : String(error?.message || error);
    return { ok: false, status: 0, terms: [], error: reason };
  }
}

async function spacedCalls(queries, options) {
  const spacing = options.spacingMs ?? 150;
  const results = [];
  for (const [index, query] of queries.entries()) {
    if (index > 0) {
      await new Promise((resolve) => setTimeout(resolve, spacing));
    }
    results.push(await requestSuggestions(query, options));
  }
  return results;
}

export function isAutocompleteMode(mode) {
  return AUTOCOMPLETE_MODES.includes(mode);
}

export function autocompleteQueries({ seed, modes }) {
  const queries = [];
  if (modes.includes("related")) queries.push(seed);
  if (modes.includes("questions")) for (const prefix of QUESTION_PREFIXES) queries.push(`${seed} ${prefix}`);
  if (modes.includes("alphabet")) for (const letter of ALPHABET_LETTERS) queries.push(`${seed} ${letter}`);
  return queries;
}

export function queriesToKinds(query) {
  if (QUESTION_PREFIXES.some((prefix) => query.endsWith(` ${prefix}`))) return ["questions"];
  if (ALPHABET_LETTERS.some((letter) => query.endsWith(` ${letter}`)) && query.split(" ").length > 2) return ["alphabet"];
  return ["related"];
}

export async function collectAutocomplete({ seed, country, language, modes, baseUrl = DEFAULT_BASE, timeoutMs = 6000, spacingMs }) {
  const activeModes = modes.filter((mode) => isAutocompleteMode(mode));
  const queries = autocompleteQueries({ seed, modes: activeModes });
  const responses = await spacedCalls(queries, { country, language, baseUrl, timeoutMs, spacingMs });
  const terms = [];
  const errors = [];
  let ok = false;
  for (const [index, response] of responses.entries()) {
    if (response.ok) {
      ok = true;
      for (const term of response.terms) {
        terms.push({ term, kind: queriesToKinds(queries[index])[0] });
      }
    } else if (response.error) {
      errors.push(response.error);
    }
  }
  if (!ok) {
    return { ok: false, status: responses[0]?.status ?? 0, terms: [], error: errors[0] || "unavailable" };
  }
  return { ok: true, status: responses[0]?.status ?? 200, terms, error: errors.length > 0 ? `${errors.length} request(s) failed` : null };
}
