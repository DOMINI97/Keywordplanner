// Per-provider outbound request budgets.
//
// Route-level rate limits (lib/rateLimit.js) stop one browser from hammering an
// endpoint. They do not stop a single legitimate request from spending dozens
// of provider calls — bulk discovery with alphabet expansion, metrics refresh
// across 50 terms, or background jobs. This module caps actual provider
// requests across all callers (routes, jobs, lib helpers) in a sliding window.
//
// Budgets live per process, matching the local single-user deployment model.
export const PROVIDER_BUDGETS = {
  google_autocomplete: { limit: 60, windowMs: 60_000 },
  google_trends: { limit: 30, windowMs: 60_000 },
  google_ads: { limit: 10, windowMs: 60_000 },
  google_search_console: { limit: 10, windowMs: 60_000 },
  serp_external: { limit: 30, windowMs: 60_000 },
  dataforseo_serp: { limit: 30, windowMs: 60_000 },
  dataforseo_keywords: { limit: 10, windowMs: 60_000 },
  dataforseo_labs: { limit: 10, windowMs: 60_000 },
  ollama: { limit: 60, windowMs: 60_000 },
  gemini: { limit: 15, windowMs: 60_000 },
};

export const DEFAULT_PROVIDER_BUDGET = { limit: 20, windowMs: 60_000 };

const PROVIDER_LABELS = {
  google_autocomplete: "Google Autocomplete",
  google_trends: "Google Trends",
  google_ads: "Google Ads",
  google_search_console: "Google Search Console",
  serp_external: "the external SERP provider",
  dataforseo_serp: "DataForSEO SERP",
  dataforseo_keywords: "DataForSEO keyword data",
  dataforseo_labs: "DataForSEO Labs",
  ollama: "Ollama",
  gemini: "Google Gemini",
};

// provider -> timestamps of consumed request slots (ms).
const spent = new Map();

export function providerBudget(provider) {
  return PROVIDER_BUDGETS[provider] || DEFAULT_PROVIDER_BUDGET;
}

// Reserve `cost` provider requests. Returns ok:false with retryAfterMs when the
// window is full; nothing is consumed in that case.
export function consumeProviderBudget(provider, { cost = 1, now = Date.now() } = {}) {
  const budget = providerBudget(provider);
  const cutoff = now - budget.windowMs;
  const timestamps = (spent.get(provider) || []).filter((timestamp) => timestamp > cutoff);
  const remaining = Math.max(0, budget.limit - timestamps.length);
  if (cost > 0 && timestamps.length + cost > budget.limit) {
    spent.set(provider, timestamps);
    return {
      ok: false,
      remaining,
      limit: budget.limit,
      windowMs: budget.windowMs,
      retryAfterMs: timestamps.length > 0 ? Math.max(0, timestamps[0] + budget.windowMs - now) : budget.windowMs,
    };
  }
  for (let index = 0; index < cost; index += 1) timestamps.push(now);
  spent.set(provider, timestamps);
  return {
    ok: true,
    remaining: Math.max(0, budget.limit - timestamps.length),
    limit: budget.limit,
    windowMs: budget.windowMs,
    retryAfterMs: 0,
  };
}

export function providerBudgetMessage(provider, result) {
  const label = PROVIDER_LABELS[provider] || provider;
  const seconds = Math.max(1, Math.ceil((result?.retryAfterMs || 0) / 1000));
  return `${label} request budget reached. Try again in ${seconds}s.`;
}

export function resetProviderBudgets() {
  spent.clear();
}

// Snapshot for diagnostics/tests: never exposes credentials, only counters.
export function providerBudgetSnapshot(now = Date.now()) {
  return Object.entries(PROVIDER_BUDGETS).map(([provider, budget]) => {
    const timestamps = (spent.get(provider) || []).filter((timestamp) => timestamp > now - budget.windowMs);
    return {
      provider,
      used: timestamps.length,
      limit: budget.limit,
      windowMs: budget.windowMs,
      remaining: Math.max(0, budget.limit - timestamps.length),
      resetInMs: timestamps.length > 0 ? Math.max(0, timestamps[0] + budget.windowMs - now) : 0,
    };
  });
}
