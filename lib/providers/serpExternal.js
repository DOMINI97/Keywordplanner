// Optional external SERP provider. Kept generic and vendor-neutral: point
// SERP_EXTERNAL_ENDPOINT at any permitted, paid SERP API that accepts
// `q`, `gl`, `hl`, `api_key` query parameters and returns SerpAPI-style
// JSON (`organic_results` with position/title/link/snippet fields).
// The app never calls this unless both env vars are set.
export const SERP_EXTERNAL_ENV_VARS = {
  endpoint: "SERP_EXTERNAL_ENDPOINT",
  apiKey: "SERP_EXTERNAL_API_KEY",
};

export const SERP_EXTERNAL_REQUIRED_ENV_VARS = Object.values(SERP_EXTERNAL_ENV_VARS);

export function serpExternalCredentials(env = process.env) {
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
  return { credentials, missing, configured: missing.length === 0 };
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

export async function fetchExternalSerp({
  term,
  country,
  language,
  env = process.env,
  timeoutMs = 20000,
} = {}) {
  const { credentials, missing, configured } = serpExternalCredentials(env);
  if (!configured) {
    return { ok: false, status: 0, results: [], error: "credentials_not_configured", missing };
  }
  if (!isValidSerpExternalEndpoint(credentials.endpoint)) {
    return { ok: false, status: 0, results: [], error: "invalid_endpoint" };
  }
  const clean = String(term || "").trim();
  if (!clean) {
    return { ok: false, status: 0, results: [], error: "term_required" };
  }

  const url = new URL(credentials.endpoint);
  url.searchParams.set("q", clean);
  if (country) url.searchParams.set("gl", String(country).toLowerCase());
  if (language) url.searchParams.set("hl", String(language).toLowerCase());
  url.searchParams.set("api_key", credentials.apiKey);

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
