// Google Gemini cloud AI provider.
//
// Credentials are read only from server-side environment variables. The API
// key is sent in the x-goog-api-key header, never in a URL, log line, response,
// or browser bundle.

export const GEMINI_ENV_VARS = {
  apiKey: "GEMINI_API_KEY",
  apiKeyAlias: "GOOGLE_GENERATIVE_AI_API_KEY",
  model: "GEMINI_MODEL",
  timeoutMs: "GEMINI_TIMEOUT_MS",
  baseUrl: "GEMINI_API_BASE_URL",
};

export const GEMINI_DEFAULT_MODEL = "gemini-2.5-flash";
export const GEMINI_DEFAULT_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";

function clampTimeout(value, fallback, min = 1000, max = 180000) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
}

function cleanModel(value) {
  return String(value || "").trim().replace(/^models\//i, "");
}

export function geminiConfig(env = process.env) {
  const apiKey = String(env.GEMINI_API_KEY || env.GOOGLE_GENERATIVE_AI_API_KEY || "").trim();
  const baseUrl = String(env.GEMINI_API_BASE_URL || GEMINI_DEFAULT_BASE_URL).trim().replace(/\/+$/, "");
  return {
    provider: "gemini",
    apiKey,
    baseUrl,
    model: cleanModel(env.GEMINI_MODEL || GEMINI_DEFAULT_MODEL),
    timeoutMs: clampTimeout(env.GEMINI_TIMEOUT_MS, 45000),
    configured: Boolean(apiKey),
    missing: apiKey ? [] : ["GEMINI_API_KEY"],
  };
}

export function parseGeminiModels(body) {
  const models = Array.isArray(body?.models) ? body.models : [];
  return models
    .filter((entry) => {
      const methods = entry?.supportedGenerationMethods;
      return !Array.isArray(methods) || methods.includes("generateContent");
    })
    .map((entry) => cleanModel(entry?.name))
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));
}

export function geminiErrorForStatus(status, body) {
  if (status === 400) {
    const message = String(body?.error?.message || "");
    return /api key|credential|permission/i.test(message) ? "auth_failed" : "invalid_request";
  }
  if (status === 401 || status === 403) return "auth_failed";
  if (status === 404) return "model_not_found";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "provider_error";
  return `HTTP ${status}`;
}

function providerError(error) {
  const name = String(error?.name || "");
  if (name === "TimeoutError" || name === "AbortError") return "timeout";
  return "unreachable";
}

export async function listGeminiModels({ env = process.env, timeoutMs = 2500, fetchImpl = fetch } = {}) {
  const config = geminiConfig(env);
  if (!config.configured) {
    return { ok: false, status: 0, models: [], error: "not_configured", missing: config.missing };
  }
  try {
    const response = await fetchImpl(`${config.baseUrl}/models`, {
      headers: { Accept: "application/json", "x-goog-api-key": config.apiKey },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        models: [],
        error: geminiErrorForStatus(response.status, body),
      };
    }
    return { ok: true, status: response.status, models: parseGeminiModels(body) };
  } catch (error) {
    return { ok: false, status: 0, models: [], error: providerError(error) };
  }
}

export async function generateGeminiJson({
  prompt,
  system,
  model,
  env = process.env,
  timeoutMs,
  fetchImpl = fetch,
  temperature = 0.2,
} = {}) {
  const config = geminiConfig(env);
  const selectedModel = cleanModel(model || config.model);
  if (!config.configured) {
    return {
      ok: false,
      status: 0,
      text: "",
      model: selectedModel,
      error: "not_configured",
      missing: config.missing,
    };
  }
  if (!String(prompt || "").trim()) {
    return { ok: false, status: 0, text: "", model: selectedModel, error: "prompt_required" };
  }

  const payload = {
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: {
      temperature,
      responseMimeType: "application/json",
    },
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
  };

  const call = async (body) => {
    try {
      const response = await fetchImpl(
        `${config.baseUrl}/models/${encodeURIComponent(selectedModel)}:generateContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            "x-goog-api-key": config.apiKey,
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(clampTimeout(timeoutMs, config.timeoutMs)),
        },
      );
      const json = await response.json().catch(() => null);
      return { response, json };
    } catch (error) {
      return { error };
    }
  };

  let { response, json, error } = await call(payload);
  // A few older models reject responseMimeType; retry once without it rather
  // than failing a valid provider. The JSON validation still protects us.
  if (response?.status === 400) {
    const { generationConfig, ...withoutMime } = payload;
    const retry = await call({ ...withoutMime, generationConfig: { temperature } });
    if (retry.response?.ok) {
      response = retry.response;
      json = retry.json;
      error = undefined;
    }
  }

  if (error) {
    return { ok: false, status: 0, text: "", model: selectedModel, error: providerError(error) };
  }
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      text: "",
      model: selectedModel,
      error: geminiErrorForStatus(response.status, json),
    };
  }
  if (json?.promptFeedback?.blockReason) {
    return { ok: false, status: response.status, text: "", model: selectedModel, error: "blocked" };
  }
  const parts = json?.candidates?.[0]?.content?.parts;
  const text = Array.isArray(parts) ? parts.map((part) => part?.text || "").join("") : "";
  if (!text.trim()) {
    return { ok: false, status: response.status, text: "", model: selectedModel, error: "empty_response" };
  }
  return { ok: true, status: response.status, text, model: selectedModel };
}
