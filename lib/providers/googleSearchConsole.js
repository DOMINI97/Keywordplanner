import { requestAccessToken } from "./googleAds";

import { consumeProviderBudget, providerBudgetMessage } from "../providerBudget";

const GSC_ENV_VARS = {
  clientId: "GSC_CLIENT_ID",
  clientSecret: "GSC_CLIENT_SECRET",
  refreshToken: "GSC_REFRESH_TOKEN",
  siteUrl: "GSC_SITE_URL",
};

export const GSC_REQUIRED_ENV_VARS = Object.values(GSC_ENV_VARS);

export function gscCredentials(env = process.env) {
  const credentials = {};
  const missing = [];
  for (const [key, envVar] of Object.entries(GSC_ENV_VARS)) {
    const value = env[envVar];
    if (typeof value === "string" && value.trim().length > 0) {
      credentials[key] = value.trim();
    } else {
      missing.push(envVar);
    }
  }
  return { credentials, missing, configured: missing.length === 0 };
}

export function isGscConfigured(env = process.env) {
  return gscCredentials(env).configured;
}

// Accepts "sc-domain:example.com" or a full "https://www.example.com/" URL.
export function isValidGscSiteUrl(siteUrl) {
  const value = String(siteUrl || "").trim();
  if (value.toLowerCase().startsWith("sc-domain:")) {
    return value.length > "sc-domain:".length;
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function buildSearchAnalyticsUrl(siteUrl, { baseUrl = "https://searchconsole.googleapis.com" } = {}) {
  return `${baseUrl}/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`;
}

// Parses a searchAnalytics response into normalized rows.
// GSC only reports rows for dates with enough impressions; missing dates are honest gaps.
export function parseSearchAnalytics(responseJson) {
  const rows = Array.isArray(responseJson?.rows) ? responseJson.rows : [];
  return rows
    .map((row) => {
      const keys = Array.isArray(row?.keys) ? row.keys.map((key) => String(key ?? "")) : [];
      const impressions = Number(row?.impressions);
      const clicks = Number(row?.clicks);
      const position = Number(row?.position);
      const ctr = Number(row?.ctr);
      return {
        keys,
        impressions: Number.isFinite(impressions) ? impressions : null,
        clicks: Number.isFinite(clicks) ? clicks : null,
        position: Number.isFinite(position) ? position : null,
        ctr: Number.isFinite(ctr) ? ctr : null,
      };
    })
    .filter((row) => row.keys.length > 0);
}

export function isoDaysAgo(days, { now = new Date() } = {}) {
  const date = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  return date.toISOString().slice(0, 10);
}

async function gscRequest({ credentials, accessToken, payload, timeoutMs = 20000, baseUrl }) {
  const url = buildSearchAnalyticsUrl(credentials.siteUrl, { baseUrl });
  try {
    const budget = consumeProviderBudget("google_search_console");
    if (!budget.ok) {
      return { networkError: providerBudgetMessage("google_search_console", budget) };
    }
    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });
    return response;
  } catch (error) {
    return { networkError: error?.name === "TimeoutError" || error?.name === "AbortError" ? "timeout" : String(error?.message || error) };
  }
}

// Keyword discovery: top queries driving impressions for the authorized property.
export async function fetchKeywordQueries({
  env = process.env,
  days = 28,
  rowLimit = 100,
  baseUrl = "https://searchconsole.googleapis.com",
  tokenUrl = "https://oauth2.googleapis.com/token",
  timeoutMs = 20000,
} = {}) {
  const { credentials, missing, configured } = gscCredentials(env);
  if (!configured) {
    return { ok: false, status: 0, rows: [], error: "credentials_not_configured", missing };
  }
  if (!isValidGscSiteUrl(credentials.siteUrl)) {
    return { ok: false, status: 0, rows: [], error: "invalid_site_url" };
  }

  const token = await requestAccessToken(
    { clientId: credentials.clientId, clientSecret: credentials.clientSecret, refreshToken: credentials.refreshToken },
    { tokenUrl },
  );
  if (!token.ok) {
    return { ok: false, status: token.status, rows: [], error: `oauth: ${token.error}` };
  }

  const payload = {
    startDate: isoDaysAgo(days),
    endDate: isoDaysAgo(0),
    dimensions: ["query"],
    rowLimit: Math.min(rowLimit, 200),
    dataState: "final",
  };

  const response = await gscRequest({ credentials, accessToken: token.accessToken, payload, timeoutMs, baseUrl });
  if (response.networkError) {
    return { ok: false, status: 0, rows: [], error: response.networkError };
  }
  if (response.status === 401 || response.status === 403) {
    return { ok: false, status: response.status, rows: [], error: "auth_failed" };
  }
  if (response.status === 429) {
    return { ok: false, status: response.status, rows: [], error: "rate_limited" };
  }
  if (!response.ok) {
    return { ok: false, status: response.status, rows: [], error: `HTTP ${response.status}` };
  }
  const body = await response.json().catch(() => null);
  if (!body) {
    return { ok: false, status: response.status, rows: [], error: "invalid response body" };
  }
  const rows = parseSearchAnalytics(body).map((row) => ({
    query: row.keys[0],
    impressions: row.impressions,
    clicks: row.clicks,
    position: row.position,
    ctr: row.ctr,
  }));
  return { ok: true, status: response.status, rows, siteUrl: credentials.siteUrl };
}

// Position history for one query: daily average position for the authorized
// property. GSC omits days without enough impressions; missing days are honest gaps.
export async function fetchQueryPositionHistory({
  term,
  env = process.env,
  days = 90,
  baseUrl = "https://searchconsole.googleapis.com",
  tokenUrl = "https://oauth2.googleapis.com/token",
  timeoutMs = 20000,
} = {}) {
  const { credentials, missing, configured } = gscCredentials(env);
  if (!configured) {
    return { ok: false, status: 0, series: [], error: "credentials_not_configured", missing };
  }
  if (!isValidGscSiteUrl(credentials.siteUrl)) {
    return { ok: false, status: 0, series: [], error: "invalid_site_url" };
  }
  const clean = String(term || "").trim();
  if (!clean) {
    return { ok: false, status: 0, series: [], error: "term_required" };
  }

  const token = await requestAccessToken(
    { clientId: credentials.clientId, clientSecret: credentials.clientSecret, refreshToken: credentials.refreshToken },
    { tokenUrl },
  );
  if (!token.ok) {
    return { ok: false, status: token.status, series: [], error: `oauth: ${token.error}` };
  }

  const payload = {
    startDate: isoDaysAgo(days),
    endDate: isoDaysAgo(0),
    dimensions: ["date"],
    rowLimit: Math.min(days, 200),
    dataState: "final",
    dimensionFilterGroups: [
      {
        filters: [{ dimension: "QUERY", expression: clean, operator: "equals" }],
      },
    ],
  };

  const response = await gscRequest({ credentials, accessToken: token.accessToken, payload, timeoutMs, baseUrl });
  if (response.networkError) {
    return { ok: false, status: 0, series: [], error: response.networkError };
  }
  if (response.status === 401 || response.status === 403) {
    return { ok: false, status: response.status, series: [], error: "auth_failed" };
  }
  if (response.status === 429) {
    return { ok: false, status: response.status, series: [], error: "rate_limited" };
  }
  if (!response.ok) {
    return { ok: false, status: response.status, series: [], error: `HTTP ${response.status}` };
  }
  const body = await response.json().catch(() => null);
  if (!body) {
    return { ok: false, status: response.status, series: [], error: "invalid response body" };
  }
  const series = parseSearchAnalytics(body)
    .filter((row) => row.position !== null)
    .map((row) => ({ date: row.keys[0], position: row.position }));
  return { ok: true, status: response.status, series, siteUrl: credentials.siteUrl };
}
