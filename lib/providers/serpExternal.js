// External SERP provider. DataForSEO is used when configured (live Google
// organic results); otherwise point SERP_EXTERNAL_ENDPOINT at any permitted,
// paid SERP API that accepts `q`, `gl`, `hl`, `api_key` query parameters and
// returns SerpAPI-style JSON (`organic_results` with position/title/link/snippet
// fields). The app never calls either unless credentials are set.
import { consumeProviderBudget, providerBudgetMessage } from "../providerBudget";
import {
  fetchDataForSeoOrganic,
  isDataForSeoConfigured,
} from "./dataForSeo";

const SERP_EXTERNAL_ENV_VARS = {
  endpoint: "SERP_EXTERNAL_ENDPOINT",
  apiKey: "SERP_EXTERNAL_API_KEY",
};

export const SERP_EXTERNAL_REQUIRED_ENV_VARS = Object.values(SERP_EXTERNAL_ENV_VARS);

// DataForSEO is preferred when configured because it returns live Google
// organic results; otherwise the generic SerpAPI-style endpoint is used.
export function serpExternalCredentials(env = process.env) {
  if (isDataForSeoConfigured(env)) {
    return { credentials: {}, missing: [], configured: true, provider: "dataforseo" };
  }
  const credentials = {};
  const missing = [];
  for (const [key, envVar] of Object.entries(SERP_EXTERNAL_ENV_VARS)) {
    const value = env[envVar];
    if (typeof value === "string" && value.trim().length > 0) {
      credentials[key] = value.trim();
    } else {
      missing.push(envVar);
    }
  }
  if (missing.length === 0) {
    return { credentials, missing, configured: true, provider: "external_endpoint" };
  }
  return { credentials, missing, configured: false, provider: null };
}

export function selectedSerpProvider(env = process.env) {
  return serpExternalCredentials(env).provider;
}

export function isSerpExternalConfigured(env = process.env) {
  return serpExternalCredentials(env).configured;
}

export function isValidSerpExternalEndpoint(endpoint) {
  try {
    const parsed = new URL(String(endpoint || ""));
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

// Normalizes a SerpAPI-style response body into internal rows.
export function normalizeExternalResults(body) {
  const list = Array.isArray(body?.organic_results)
    ? body.organic_results
    : Array.isArray(body?.results)
      ? body.results
      : [];
  const rows = [];
  for (const entry of list) {
    const url = String(entry?.url || entry?.link || "").trim();
    const title = String(entry?.title || "").trim();
    if (!url || !title) continue;
    const position = Number(entry?.position ?? entry?.rank);
    rows.push({
      url,
      title,
      position: Number.isFinite(position) && position >= 1 ? Math.round(position) : null,
      snippet: typeof entry?.snippet === "string" && entry.snippet.trim() ? entry.snippet.trim() : null,
    });
  }
  return rows;
}

// Maps a raw provider error code to a human-readable reason. Kept honest:
// it never claims a lookup succeeded and never hides the underlying failure.
const SERP_EXTERNAL_ERROR_HINTS = {
  credentials_not_configured: "provider credentials are missing",
  invalid_endpoint: "SERP_EXTERNAL_ENDPOINT is not a valid HTTPS URL",
  term_required: "no search term was provided",
  auth_failed: "the provider rejected the credentials (HTTP 401/403); check SERP_EXTERNAL_API_KEY and that the endpoint matches the provider's API format",
  payment_required: "the provider account has no remaining balance (HTTP 402)",
  rate_limited: "the provider rate limit or plan quota was reached (HTTP 429)",
  timeout: "the provider did not respond within 20 seconds",
  "invalid response body": "the provider returned a body that is not JSON",
};

export function describeSerpExternalError(error) {
  const value = String(error || "").trim();
  if (!value) return "unknown error";
  const hint = SERP_EXTERNAL_ERROR_HINTS[value];
  if (hint) return hint;
  const httpStatus = /^HTTP (\d{3})$/.exec(value);
  if (httpStatus) return `the provider returned HTTP ${httpStatus[1]}`;
  // Budget messages and other long explanations are already readable.
  if (value.length > 30 && value.includes(" ")) return value;
  return `request failed: ${value.slice(0, 200)}`;
}

export async function fetchExternalSerp({
  term,
  country,
  language,
  env = process.env,
  timeoutMs = 20000,
} = {}) {
  const { credentials, missing, configured, provider } = serpExternalCredentials(env);
  if (!configured) {
    return { ok: false, status: 0, results: [], error: "credentials_not_configured", missing };
  }
  const clean = String(term || "").trim();
  if (!clean) {
    return { ok: false, status: 0, results: [], error: "term_required" };
  }
  if (provider === "dataforseo") {
    const response = await fetchDataForSeoOrganic({
      term: clean,
      country,
      language,
      depth: 10,
      env,
      timeoutMs: Math.max(timeoutMs, 120000),
    });
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        results: [],
        error: response.error,
        missing: response.missing,
        provider: "dataforseo",
      };
    }
    return { ok: true, status: response.status, results: response.results, provider: "dataforseo" };
  }
  if (!isValidSerpExternalEndpoint(credentials.endpoint)) {
    return { ok: false, status: 0, results: [], error: "invalid_endpoint" };
  }

  const url = new URL(credentials.endpoint);
  url.searchParams.set("q", clean);
  if (country) url.searchParams.set("gl", String(country).toLowerCase());
  if (language) url.searchParams.set("hl", String(language).toLowerCase());
  url.searchParams.set("api_key", credentials.apiKey);

  const budget = consumeProviderBudget("serp_external");
  if (!budget.ok) {
    return { ok: false, status: 429, results: [], error: providerBudgetMessage("serp_external", budget) };
  }

  try {
    const response = await fetch(url.toString(), {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status === 401 || response.status === 403) {
      return { ok: false, status: response.status, results: [], error: "auth_failed" };
    }
    if (response.status === 429) {
      return { ok: false, status: response.status, results: [], error: "rate_limited" };
    }
    if (!response.ok) {
      return { ok: false, status: response.status, results: [], error: `HTTP ${response.status}` };
    }
    const body = await response.json().catch(() => null);
    if (!body) {
      return { ok: false, status: response.status, results: [], error: "invalid response body" };
    }
    return { ok: true, status: response.status, results: normalizeExternalResults(body) };
  } catch (error) {
    const reason = error?.name === "TimeoutError" || error?.name === "AbortError" ? "timeout" : String(error?.message || error);
    return { ok: false, status: 0, results: [], error: reason };
  }
}
