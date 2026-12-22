// Ollama local AI provider.
//
// The endpoint is configured server-side (OLLAMA_BASE_URL) rather than by the
// browser: letting users point the server at arbitrary URLs would be an SSRF
// risk. No credentials are required for the default local daemon.

export const OLLAMA_ENV_VARS = {
  baseUrl: "OLLAMA_BASE_URL",
  model: "OLLAMA_MODEL",
  timeoutMs: "OLLAMA_TIMEOUT_MS",
};

export const OLLAMA_DEFAULT_BASE_URL = "http://127.0.0.1:11434";
export const OLLAMA_DEFAULT_MODEL = "llama3.2";

function clampTimeout(value, fallback, min = 1000, max = 180000) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
}

function cleanBaseUrl(value) {
  return String(value || "").trim().replace(/\/+$/, "");
}

export function isValidOllamaBaseUrl(value) {
  try {
    const url = new URL(String(value || ""));
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export function ollamaConfig(env = process.env) {
  const baseUrl = cleanBaseUrl(env.OLLAMA_BASE_URL || OLLAMA_DEFAULT_BASE_URL);
  const model = String(env.OLLAMA_MODEL || OLLAMA_DEFAULT_MODEL).trim();
  return {
    provider: "ollama",
    baseUrl,
    model,
    timeoutMs: clampTimeout(env.OLLAMA_TIMEOUT_MS, 60000),
    configured: isValidOllamaBaseUrl(baseUrl),
    missing: [],
    endpointSource: OLLAMA_ENV_VARS.baseUrl,
  };
}

export function parseOllamaModels(body) {
  const models = Array.isArray(body?.models) ? body.models : [];
  return models
    .map((entry) => String(entry?.name || entry?.model || "").trim())
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));
}

function providerError(error) {
  const name = String(error?.name || "");
  if (name === "TimeoutError" || name === "AbortError") return "timeout";
  if (error instanceof TypeError) return "unreachable";
  return "unreachable";
}

// Thinking models (e.g. Qwen3) can spend minutes reasoning before returning
// JSON. For short structured tasks we disable thinking by default so a local
// model answers within the request timeout. Capability detection is cached per
// endpoint+model, and a failed probe simply leaves the request unchanged.
const thinkingCapabilityCache = new Map();

export async function modelSupportsThinking({
  model,
  baseUrl,
  fetchImpl = fetch,
  timeoutMs = 2000,
} = {}) {
  const key = `${baseUrl}|${model}`;
  if (thinkingCapabilityCache.has(key)) return thinkingCapabilityCache.get(key);
  try {
    const response = await fetchImpl(`${baseUrl}/api/show`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ model }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      thinkingCapabilityCache.set(key, false);
      return false;
    }
    const body = await response.json().catch(() => null);
    const supported = Array.isArray(body?.capabilities) && body.capabilities.includes("thinking");
    thinkingCapabilityCache.set(key, supported);
    return supported;
  } catch {
    thinkingCapabilityCache.set(key, false);
    return false;
  }
}

export function resetOllamaCapabilityCache() {
  thinkingCapabilityCache.clear();
}

export async function listOllamaModels({ env = process.env, timeoutMs = 2500, fetchImpl = fetch } = {}) {
  const config = ollamaConfig(env);
  if (!config.configured) {
    return { ok: false, status: 0, models: [], error: "invalid_endpoint" };
  }
  try {
    const response = await fetchImpl(`${config.baseUrl}/api/tags`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      return { ok: false, status: response.status, models: [], error: `HTTP ${response.status}` };
    }
    const body = await response.json().catch(() => null);
    if (!body) return { ok: false, status: response.status, models: [], error: "invalid response body" };
    return { ok: true, status: response.status, models: parseOllamaModels(body) };
  } catch (error) {
    return { ok: false, status: 0, models: [], error: providerError(error) };
  }
}

export async function generateOllamaJson({
  prompt,
  system,
  model,
  env = process.env,
  timeoutMs,
  fetchImpl = fetch,
  temperature = 0.2,
} = {}) {
  const config = ollamaConfig(env);
  const selectedModel = String(model || config.model).trim();
  if (!config.configured) {
    return { ok: false, status: 0, text: "", model: selectedModel, error: "invalid_endpoint" };
  }
  if (!String(prompt || "").trim()) {
    return { ok: false, status: 0, text: "", model: selectedModel, error: "prompt_required" };
  }
  const thinkingAllowed = String(env.OLLAMA_THINK ?? "false").toLowerCase() === "true";
  const disableThinking = !thinkingAllowed && await modelSupportsThinking({
    model: selectedModel,
    baseUrl: config.baseUrl,
    fetchImpl,
  });
  try {
    const response = await fetchImpl(`${config.baseUrl}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        model: selectedModel,
        prompt,
        ...(system ? { system } : {}),
        stream: false,
        format: "json",
        ...(disableThinking ? { think: false } : {}),
        options: { temperature },
      }),
      signal: AbortSignal.timeout(clampTimeout(timeoutMs, config.timeoutMs)),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      const detail = String(body?.error || "");
      const error = response.status === 404 && /model/i.test(detail)
        ? "model_not_found"
        : response.status === 429
          ? "rate_limited"
          : response.status >= 500
            ? "provider_error"
            : `HTTP ${response.status}`;
      return { ok: false, status: response.status, text: "", model: selectedModel, error };
    }
    const text = String(body?.response || "");
    if (!text.trim()) {
      return { ok: false, status: response.status, text: "", model: selectedModel, error: "empty_response" };
    }
    return { ok: true, status: response.status, text, model: selectedModel };
  } catch (error) {
    return { ok: false, status: 0, text: "", model: selectedModel, error: providerError(error) };
  }
}
