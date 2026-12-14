// Optional DataForSEO provider.
//
// DataForSEO supplies live Google SERPs, Google Ads keyword data and its own
// Keyword Difficulty metric. Everything stays optional: without credentials the
// app behaves exactly as before and reports the provider as not configured.
//
// Authentication is HTTP Basic, as documented at
// https://docs.dataforseo.com/v3/auth/. Either set DATAFORSEO_LOGIN and
// DATAFORSEO_PASSWORD, or put the same credentials (or their Base64 form) in
// DATAFORSEO_API_KEY.
import { consumeProviderBudget, providerBudgetMessage } from "../providerBudget";

export const DATAFORSEO_BASE_URL = "https://api.dataforseo.com";

export const DATAFORSEO_ENV_VARS = [
  "DATAFORSEO_LOGIN",
  "DATAFORSEO_PASSWORD",
  "DATAFORSEO_API_KEY",
];

// DataForSEO reuses Google Ads location codes for these country-level targets.
export const DATAFORSEO_LOCATION_CODES = {
  US: 2840,
  GB: 2826,
  PK: 2586,
  CA: 2124,
  AU: 2036,
};

const MONTH_LABELS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

function clean(value) {
  return typeof value === "string" ? value.trim() : "";
}

function basicAuth(login, password) {
  return `Basic ${Buffer.from(`${login}:${password}`, "utf8").toString("base64")}`;
}

// Accepts "login:password", an already-encoded Basic value, or the same pair in
// separate env vars. Nothing is logged; only a header value is returned.
export function dataForSeoCredentials(env = process.env) {
  const login = clean(env.DATAFORSEO_LOGIN);
  const password = clean(env.DATAFORSEO_PASSWORD);
  const apiKey = clean(env.DATAFORSEO_API_KEY);

  if (login && password) {
    return { configured: true, authorization: basicAuth(login, password), missing: [], source: "login_password" };
  }

  if (apiKey) {
    if (apiKey.includes(":")) {
      const [keyLogin, ...rest] = apiKey.split(":");
      return { configured: true, authorization: basicAuth(keyLogin, rest.join(":")), missing: [], source: "api_key" };
    }
    // A Base64 pair can be decoded to "login:password"; re-encode it so stray
    // whitespace or missing padding cannot break the header.
    try {
      const decoded = Buffer.from(apiKey, "base64").toString("utf8");
      if (decoded.includes(":")) {
        const [keyLogin, ...rest] = decoded.split(":");
        return { configured: true, authorization: basicAuth(keyLogin, rest.join(":")), missing: [], source: "api_key" };
      }
    } catch {
      // Fall through to treating the value as an already-encoded header.
    }
    return { configured: true, authorization: `Basic ${apiKey}`, missing: [], source: "api_key" };
  }

  const missing = [];
  if (!login) missing.push("DATAFORSEO_LOGIN");
  if (!password) missing.push("DATAFORSEO_PASSWORD");
  missing.push("DATAFORSEO_API_KEY");
  return { configured: false, authorization: null, missing, source: null };
}

export function isDataForSeoConfigured(env = process.env) {
  return dataForSeoCredentials(env).configured;
}

export function dataForSeoLocationCode(country) {
  return DATAFORSEO_LOCATION_CODES[String(country || "").toUpperCase()] ?? null;
}

function numberOrNull(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function normalizeCompetition(value) {
  const text = String(value || "").trim().toUpperCase();
  return text === "LOW" || text === "MEDIUM" || text === "HIGH" ? text : null;
}

function normalizeMonthlySearches(entries) {
  if (!Array.isArray(entries)) return null;
  const rows = entries
    .map((entry) => {
      const month = Number(entry?.month);
      const year = Number(entry?.year);
      const searches = numberOrNull(entry?.search_volume);
      if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isFinite(year) || searches === null) return null;
      return { month: MONTH_LABELS[month - 1], year, searches };
    })
    .filter(Boolean);
  return rows.length > 0 ? rows : null;
}

export function parseDataForSeoOrganic(body) {
  const items = body?.tasks?.[0]?.result?.[0]?.items;
  if (!Array.isArray(items)) return [];
  const rows = [];
  for (const item of items) {
    if (item?.type !== "organic") continue;
    const url = clean(item.url);
    if (!url) continue;
    const position = Number(item.rank_group ?? item.rank_absolute);
    rows.push({
      url,
      title: clean(item.title) || url,
      position: Number.isFinite(position) && position >= 1 ? Math.round(position) : null,
      snippet: clean(item.description) || null,
    });
  }
  return rows;
}

export function parseDataForSeoKeywordData(body) {
  const items = body?.tasks?.[0]?.result;
  if (!Array.isArray(items)) return [];
  const records = [];
  for (const item of items) {
    const term = clean(item?.keyword);
    if (!term) continue;
    const record = { term };
    const avgMonthlySearches = numberOrNull(item.search_volume);
    if (avgMonthlySearches !== null) record.avgMonthlySearches = avgMonthlySearches;
    const competition = normalizeCompetition(item.competition);
    if (competition) record.competition = competition;
    const competitionIndex = numberOrNull(item.competition_index);
    if (competitionIndex !== null) record.competitionIndex = competitionIndex;
    const bidLow = numberOrNull(item.low_top_of_page_bid);
    if (bidLow !== null) record.bidLow = bidLow;
    const bidHigh = numberOrNull(item.high_top_of_page_bid);
    if (bidHigh !== null) record.bidHigh = bidHigh;
    if (bidLow !== null || bidHigh !== null) record.bidCurrency = "USD per click";
    const cpc = numberOrNull(item.cpc);
    if (cpc !== null) record.cpc = cpc;
    const monthlySearchVolumes = normalizeMonthlySearches(item.monthly_searches);
    if (monthlySearchVolumes) {
      record.monthlySearchVolumes = monthlySearchVolumes;
      record.trendSource = "dataforseo";
    }
    records.push(record);
  }
  return records;
}

export function parseDataForSeoKeywordDifficulty(body) {
  const items = body?.tasks?.[0]?.result?.[0]?.items;
  if (!Array.isArray(items)) return [];
  const rows = [];
  for (const item of items) {
    const term = clean(item?.keyword);
    const score = numberOrNull(item?.keyword_difficulty);
    if (!term || score === null) continue;
    rows.push({ term, difficulty: Math.max(0, Math.min(100, Math.round(score))) });
  }
  return rows;
}

// DataForSEO returns HTTP 200 for many task-level failures, so callers must
// inspect status_code as well as the HTTP status.
export function dataForSeoErrorMessage(body, httpStatus) {
  const task = body?.tasks?.[0];
  const message = clean(task?.status_message) || clean(body?.status_message);
  if (httpStatus === 401 || httpStatus === 403) return "auth_failed";
  if (httpStatus === 402 || task?.status_code === 40200) return "payment_required";
  if (httpStatus === 429) return "rate_limited";
  if (message) return message.length > 30 ? message : `DataForSEO: ${message}`;
  if (httpStatus && httpStatus >= 400) return `HTTP ${httpStatus}`;
  return "invalid response body";
}

async function dataForSeoRequest(
  path,
  payload,
  { env = process.env, budgetKey, timeoutMs = 25000 } = {},
) {
  const credentials = dataForSeoCredentials(env);
  if (!credentials.configured) {
    return { ok: false, status: 0, error: "credentials_not_configured", missing: credentials.missing };
  }
  const budget = consumeProviderBudget(budgetKey);
  if (!budget.ok) {
    return { ok: false, status: 429, error: providerBudgetMessage(budgetKey, budget) };
  }

  try {
    const response = await fetch(`${DATAFORSEO_BASE_URL}${path}`, {
      method: "POST",
      headers: {
        Authorization: credentials.authorization,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify([payload]),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      return { ok: false, status: response.status, body, error: dataForSeoErrorMessage(body, response.status) };
    }
    const task = body?.tasks?.[0];
    if (!body || Number(body.tasks_error || 0) > 0 || (task?.status_code && task.status_code !== 20000)) {
      return { ok: false, status: response.status, body, error: dataForSeoErrorMessage(body, response.status) };
    }
    return { ok: true, status: response.status, body };
  } catch (error) {
    const reason = error?.name === "TimeoutError" || error?.name === "AbortError" ? "timeout" : String(error?.message || error);
    return { ok: false, status: 0, error: reason };
  }
}

export async function fetchDataForSeoOrganic({
  term,
  country,
  language = "en",
  depth = 10,
  env = process.env,
  timeoutMs = 120000,
} = {}) {
  const cleanTerm = clean(term);
  if (!cleanTerm) return { ok: false, status: 0, results: [], error: "term_required" };
  const locationCode = dataForSeoLocationCode(country);
  if (!locationCode) return { ok: false, status: 0, results: [], error: `no location mapping for ${country}` };

  const response = await dataForSeoRequest(
    "/v3/serp/google/organic/live/advanced",
    {
      keyword: cleanTerm,
      location_code: locationCode,
      language_code: String(language || "en").toLowerCase(),
      depth: Math.max(10, Math.min(100, Number(depth) || 10)),
      device: "desktop",
      // Google currently returns encrypted /goto redirects in organic results.
      // DataForSEO resolves them to the real destination when this is enabled
      // (it can add up to ~40s to the request).
      resolve_goto_urls: true,
    },
    { env, budgetKey: "dataforseo_serp", timeoutMs },
  );
  if (!response.ok) return { ok: false, status: response.status, results: [], error: response.error, missing: response.missing };
  return { ok: true, status: response.status, results: parseDataForSeoOrganic(response.body), provider: "dataforseo" };
}

export async function fetchDataForSeoKeywordData({
  terms,
  country,
  language = "en",
  env = process.env,
  timeoutMs = 25000,
} = {}) {
  const cleanTerms = [...new Set((Array.isArray(terms) ? terms : []).map(clean).filter(Boolean))].slice(0, 1000);
  if (cleanTerms.length === 0) return { ok: false, status: 0, results: [], error: "term_required" };
  const locationCode = dataForSeoLocationCode(country);
  if (!locationCode) return { ok: false, status: 0, results: [], error: `no location mapping for ${country}` };

  const response = await dataForSeoRequest(
    "/v3/keywords_data/google_ads/search_volume/live",
    {
      keywords: cleanTerms,
      location_code: locationCode,
      language_code: String(language || "en").toLowerCase(),
      search_partners: false,
    },
    { env, budgetKey: "dataforseo_keywords", timeoutMs },
  );
  if (!response.ok) return { ok: false, status: response.status, results: [], error: response.error, missing: response.missing };
  return { ok: true, status: response.status, results: parseDataForSeoKeywordData(response.body), provider: "dataforseo" };
}

export async function fetchDataForSeoKeywordDifficulty({
  terms,
  country,
  language = "en",
  env = process.env,
  timeoutMs = 25000,
} = {}) {
  const cleanTerms = [...new Set((Array.isArray(terms) ? terms : []).map(clean).filter(Boolean))].slice(0, 1000);
  if (cleanTerms.length === 0) return { ok: false, status: 0, results: [], error: "term_required" };
  const locationCode = dataForSeoLocationCode(country);
  if (!locationCode) return { ok: false, status: 0, results: [], error: `no location mapping for ${country}` };

  const response = await dataForSeoRequest(
    "/v3/dataforseo_labs/google/bulk_keyword_difficulty/live",
    {
      keywords: cleanTerms,
      location_code: locationCode,
      language_code: String(language || "en").toLowerCase(),
    },
    { env, budgetKey: "dataforseo_labs", timeoutMs },
  );
  if (!response.ok) return { ok: false, status: response.status, results: [], error: response.error, missing: response.missing };
  return { ok: true, status: response.status, results: parseDataForSeoKeywordDifficulty(response.body), provider: "dataforseo" };
}

export function describeDataForSeoError(error) {
  const value = clean(error);
  if (!value) return "unknown error";
  if (value === "credentials_not_configured") return "DataForSEO credentials are missing";
  if (value === "auth_failed") return "DataForSEO rejected the credentials (HTTP 401/403). Copy the API login and API password from https://app.dataforseo.com/api-access (not your account password).";
  if (value === "payment_required") return "DataForSEO reports Payment Required (HTTP 402): the account balance is exhausted or negative. Add funds at https://app.dataforseo.com/billing and retry.";
  if (value === "rate_limited") return "DataForSEO rate limit or account quota was reached";
  if (value === "timeout") return "DataForSEO did not respond in time";
  if (value.includes(" ")) return value;
  return `DataForSEO request failed: ${value.slice(0, 200)}`;
}
