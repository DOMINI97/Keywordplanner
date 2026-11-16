// Developer tokens were sunset by Google on 2026-09-09 and are no longer sent
// with API requests; access is tied to the Google Cloud project that owns the
// OAuth client instead.
export const GOOGLE_ADS_ENV_VARS = {
  customerId: "GOOGLE_ADS_CUSTOMER_ID",
  clientId: "GOOGLE_ADS_CLIENT_ID",
  clientSecret: "GOOGLE_ADS_CLIENT_SECRET",
  refreshToken: "GOOGLE_ADS_REFRESH_TOKEN",
};

export const OPTIONAL_ENV_VARS = {
  loginCustomerId: "GOOGLE_ADS_LOGIN_CUSTOMER_ID",
};

export const REQUIRED_ENV_VARS = Object.values(GOOGLE_ADS_ENV_VARS);

// Verified Google Ads API constant IDs (developers.google.com reference tables).
export const GEO_TARGETS = {
  US: 2840,
  GB: 2826,
  PK: 2586,
  CA: 2124,
  AU: 2036,
};

export const LANGUAGE_CONSTANTS = {
  en: 1000,
  ur: 1041,
  hi: 1023,
  ar: 1019,
  es: 1003,
  fr: 1002,
  de: 1001,
  pt: 1014,
};

export function adsCredentials(env = process.env) {
  const credentials = {};
  const missing = [];
  for (const [key, envVar] of Object.entries(GOOGLE_ADS_ENV_VARS)) {
    const value = env[envVar];
    if (typeof value === "string" && value.trim().length > 0) {
      credentials[key] = value.trim();
    } else {
      missing.push(envVar);
    }
  }
  const loginCustomerId = env[OPTIONAL_ENV_VARS.loginCustomerId];
  if (typeof loginCustomerId === "string" && loginCustomerId.trim().length > 0) {
    credentials.loginCustomerId = loginCustomerId.trim();
  }
  return { credentials, missing, configured: missing.length === 0 };
}

export function normalizeCustomerId(customerId) {
  return String(customerId || "").replace(/\D/g, "");
}

export function isAdsConfigured(env = process.env) {
  return adsCredentials(env).configured;
}

export async function requestAccessToken({ clientId, clientSecret, refreshToken }, { tokenUrl = "https://oauth2.googleapis.com/token", timeoutMs = 10000 } = {}) {
  try {
    const response = await fetch(tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      return { ok: false, status: response.status, error: `token HTTP ${response.status}` };
    }
    const body = await response.json();
    if (!body.access_token) {
      return { ok: false, status: response.status, error: "no access token in response" };
    }
    return { ok: true, accessToken: body.access_token };
  } catch (error) {
    const reason = error?.name === "TimeoutError" || error?.name === "AbortError" ? "timeout" : String(error?.message || error);
    return { ok: false, status: 0, error: reason };
  }
}

// Parses the GenerateKeywordHistoricalMetrics response into per-term metric records.
// Bid micros are converted to account currency units (micros / 1,000,000).
export function parseHistoricalMetrics(responseJson) {
  const results = Array.isArray(responseJson?.results) ? responseJson.results : [];
  const parsed = [];
  for (const result of results) {
    const term = String(result?.text || result?.keywordMetrics?.keyword || "").trim();
    const m = result?.keywordMetrics;
    if (!term || !m) continue;
    const avgMonthlySearches = Number(m.avgMonthlySearches);
    const competitionIndex = Number(m.competitionIndex);
    const lowMicros = Number(m.lowTopOfPageBidMicros);
    const highMicros = Number(m.highTopOfPageBidMicros);
    const monthlySearchVolumes = Array.isArray(m.monthlySearchVolumes)
      ? m.monthlySearchVolumes
          .map((entry) => ({
            month: String(entry?.month || ""),
            year: Number(entry?.year),
            searches: Number(entry?.monthlySearches),
          }))
          .filter((entry) => Number.isFinite(entry.searches))
      : [];
    parsed.push({
      term,
      avgMonthlySearches: Number.isFinite(avgMonthlySearches) ? avgMonthlySearches : null,
      competition: typeof m.competition === "string" && m.competition !== "UNSPECIFIED" ? m.competition : null,
      competitionIndex: Number.isFinite(competitionIndex) ? competitionIndex : null,
      bidLow: Number.isFinite(lowMicros) ? lowMicros / 1e6 : null,
      bidHigh: Number.isFinite(highMicros) ? highMicros / 1e6 : null,
      monthlySearchVolumes,
    });
  }
  return parsed;
}

async function adsRequest(url, { credentials, accessToken, payload, timeoutMs }) {
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    "Content-Type": "application/json",
  };
  if (credentials.loginCustomerId) {
    headers["login-customer-id"] = normalizeCustomerId(credentials.loginCustomerId);
  }
  try {
    const response = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });
    return response;
  } catch (error) {
    return { networkError: error?.name === "TimeoutError" || error?.name === "AbortError" ? "timeout" : String(error?.message || error) };
  }
}

export async function fetchHistoricalMetrics({
  terms,
  country,
  language,
  env = process.env,
  baseUrl = "https://googleads.googleapis.com",
  tokenUrl = "https://oauth2.googleapis.com/token",
  apiVersion = "v19",
  timeoutMs = 20000,
  maxRetries = 1,
}) {
  const { credentials, missing, configured } = adsCredentials(env);
  if (!configured) {
    return { ok: false, status: 0, results: [], error: "credentials_not_configured", missing };
  }
  const geoId = GEO_TARGETS[country];
  const languageId = LANGUAGE_CONSTANTS[language];
  if (!geoId) {
    return { ok: false, status: 0, results: [], error: `no geo target mapping for ${country}` };
  }
  if (!languageId) {
    return { ok: false, status: 0, results: [], error: `no language constant mapping for ${language}` };
  }

  const token = await requestAccessToken(
    { clientId: credentials.clientId, clientSecret: credentials.clientSecret, refreshToken: credentials.refreshToken },
    { tokenUrl },
  );
  if (!token.ok) {
    return { ok: false, status: token.status, results: [], error: `oauth: ${token.error}` };
  }

  const url = `${baseUrl}/${apiVersion}/customers/${normalizeCustomerId(credentials.customerId)}/keywordPlanIdeas:generateKeywordHistoricalMetrics`;
  const payload = {
    keywordSeed: { keywords: terms },
    geoTargetConstants: [`geoTargetConstants/${geoId}`],
    language: `languageConstants/${languageId}`,
    keywordPlanNetwork: { keywordPlanNetworkTarget: "GOOGLE_SEARCH" },
    includeAdultKeywords: false,
    pageSize: Math.min(terms.length, 200),
  };

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    if (attempt > 0) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
    const response = await adsRequest(url, { credentials, accessToken: token.accessToken, payload, timeoutMs });
    if (response.networkError) {
      return { ok: false, status: 0, results: [], error: response.networkError };
    }
    if (response.status === 429 || response.status >= 500) {
      if (attempt < maxRetries) continue;
      return { ok: false, status: response.status, results: [], error: response.status === 429 ? "rate_limited" : `HTTP ${response.status}` };
    }
    if (response.status === 401 || response.status === 403) {
      return { ok: false, status: response.status, results: [], error: "auth_failed" };
    }
    if (!response.ok) {
      return { ok: false, status: response.status, results: [], error: `HTTP ${response.status}` };
    }
    const body = await response.json().catch(() => null);
    if (!body) {
      return { ok: false, status: response.status, results: [], error: "invalid response body" };
    }
    return { ok: true, status: response.status, results: parseHistoricalMetrics(body) };
  }
  return { ok: false, status: 0, results: [], error: "unreachable" };
}
