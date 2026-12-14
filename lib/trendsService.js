// Server-only client for the Python Trends microservice. The browser never
// talks to FastAPI directly, so the shared key stays on the server.
// SerpApi's related/topics calls can take ~30s; leave headroom before aborting.
const DEFAULT_TIMEOUT_MS = 75_000;

export class TrendsServiceError extends Error {
  constructor(message, { status = 503, kind = "unavailable" } = {}) {
    super(message);
    this.name = "TrendsServiceError";
    this.status = status;
    this.kind = kind;
  }
}

export function trendsServiceConfig() {
  const baseUrl = (process.env.TRENDS_API_URL || "").trim().replace(/\/$/, "");
  const apiKey = (process.env.TRENDS_API_KEY || "").trim();
  return { baseUrl, apiKey, configured: Boolean(baseUrl && apiKey) };
}

export async function callTrendsService(path, { method = "POST", body, query, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const { baseUrl, apiKey, configured } = trendsServiceConfig();
  if (!configured) {
    throw new TrendsServiceError(
      "The Google Trends service is not configured. Set TRENDS_API_URL and TRENDS_API_KEY, then start python-trends.",
      { status: 503, kind: "not_configured" },
    );
  }

  const url = new URL(`${baseUrl}${path.startsWith("/") ? path : `/${path}`}`);
  for (const [key, value] of Object.entries(query || {})) {
    if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
  }

  let response;
  try {
    response = await fetch(url, {
      method,
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        "x-trends-key": apiKey,
      },
      body: method === "GET" ? undefined : JSON.stringify(body || {}),
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
    throw new TrendsServiceError(
      timedOut
        ? "The Google Trends service did not respond in time. Try again, or shorten the date range."
        : "Could not reach the Google Trends service. Confirm python-trends is running.",
      { status: 503, kind: timedOut ? "timeout" : "unreachable" },
    );
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.ok) {
    const message = payload?.error || `Trends service returned HTTP ${response.status}.`;
    throw new TrendsServiceError(message, {
      status: response.status >= 400 && response.status < 500 ? response.status : 503,
      kind: payload?.kind || "provider_error",
    });
  }
  return payload;
}

export async function trendsServiceHealth() {
  const config = trendsServiceConfig();
  if (!config.configured) {
    return {
      configured: false,
      ok: false,
      message: "Set TRENDS_API_URL and TRENDS_API_KEY to enable the Google Trends service.",
    };
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const response = await fetch(`${config.baseUrl}/health`, {
      cache: "no-store",
      signal: controller.signal,
    });
    clearTimeout(timer);
    const body = await response.json().catch(() => null);
    if (!response.ok || !body) {
      return { configured: true, ok: false, message: `Trends service health check failed (HTTP ${response.status}).` };
    }
    return { configured: true, ok: true, ...body };
  } catch {
    return { configured: true, ok: false, message: "Trends service is unreachable. It starts automatically with `npm run dev`; otherwise run `npm run trends:dev`." };
  }
}
