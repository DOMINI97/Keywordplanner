// In-memory fixed-window rate limiter for expensive endpoints. Suited to the
// local single-user deployment model: counters live per process, keyed by
// endpoint bucket (not per IP — the app is intended for localhost use).
const buckets = new Map();

export function checkRateLimit(bucket, { limit, windowMs = 60_000, now = Date.now() } = {}) {
  const entry = buckets.get(bucket);
  if (!entry || now - entry.windowStart >= windowMs) {
    buckets.set(bucket, { count: 1, windowStart: now });
    return { ok: true, remaining: limit - 1, retryAfterMs: 0 };
  }
  entry.count += 1;
  if (entry.count <= limit) {
    return { ok: true, remaining: limit - entry.count, retryAfterMs: 0 };
  }
  return { ok: false, remaining: 0, retryAfterMs: Math.ceil(windowMs - (now - entry.windowStart)) };
}

export function resetRateLimits() {
  buckets.clear();
}

// Central bucket definitions so the UI can stay within honest limits.
export const RATE_LIMITS = {
  database_search: { limit: 60, windowMs: 60_000 },
  discovery: { limit: 10, windowMs: 60_000 },
  metrics_fetch: { limit: 6, windowMs: 60_000 },
  serp_lookup: { limit: 12, windowMs: 60_000 },
  serp_import: { limit: 12, windowMs: 60_000 },
  serp_analyze: { limit: 20, windowMs: 60_000 },
  intelligence: { limit: 20, windowMs: 60_000 },
  gsc: { limit: 6, windowMs: 60_000 },
  trends_refresh: { limit: 6, windowMs: 60_000 },
  jobs_run: { limit: 10, windowMs: 60_000 },
  jobs_queue: { limit: 20, windowMs: 60_000 },
  keywords_write: { limit: 30, windowMs: 60_000 },
  bulk_save: { limit: 10, windowMs: 60_000 },
  collections_write: { limit: 30, windowMs: 60_000 },
  projects_write: { limit: 30, windowMs: 60_000 },
  competitors_read: { limit: 30, windowMs: 60_000 },
  export: { limit: 12, windowMs: 60_000 },
  saved_write: { limit: 30, windowMs: 60_000 },
  keywords_delete: { limit: 20, windowMs: 60_000 },
};
