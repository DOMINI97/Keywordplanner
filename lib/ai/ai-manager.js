// Central AI manager. Every feature calls this module rather than a provider
// directly. It owns provider selection, health, fallback, retries, timeouts,
// JSON validation, caching and honest provenance.

import { createHash } from "node:crypto";
import { buildCacheKey, readCache, writeCache } from "../cache";
import { consumeProviderBudget, providerBudgetMessage } from "../providerBudget";
import { parseAndValidateJson } from "./json";
import {
  generateOllamaJson,
  listOllamaModels,
  ollamaConfig,
} from "./providers/ollama";
import {
  generateGeminiJson,
  listGeminiModels,
  geminiConfig,
} from "./providers/gemini";

export const AI_PROVIDER_IDS = ["ollama", "gemini"];
export const AI_MODES = ["auto", "local", "cloud", "manual"];
export const AI_TASKS = [
  "keyword-generation",
  "search-intent",
  "keyword-clustering",
  "content-analysis",
];

export const AI_PROVIDER_LABELS = {
  ollama: "Ollama (local)",
  gemini: "Google Gemini (cloud)",
};

export const AI_MODE_LABELS = {
  auto: "Automatic fallback (local first)",
  local: "Ollama local only",
  cloud: "Gemini cloud only",
  manual: "Manual provider selection",
};

export const AI_NOTICE =
  "AI suggestions are generated text, not verified search data. The provider and model that produced every result are recorded. Missing provider data is reported as unavailable, never invented.";

const TRANSIENT_ERRORS = new Set(["timeout", "unreachable", "provider_error", "invalid_json"]);
const DEFAULT_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function clampNumber(value, fallback, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
}

export function aiCacheTtlMs(env = process.env) {
  return clampNumber(env.AI_CACHE_TTL_MS, DEFAULT_CACHE_TTL_MS, 60_000, 30 * 24 * 60 * 60 * 1000);
}

export function isAiMode(value) {
  return AI_MODES.includes(String(value || ""));
}

export function isAiProvider(value) {
  return AI_PROVIDER_IDS.includes(String(value || ""));
}

export function aiDefaults(env = process.env) {
  const mode = isAiMode(env.AI_PROVIDER_MODE) ? env.AI_PROVIDER_MODE : "auto";
  const provider = isAiProvider(env.AI_DEFAULT_PROVIDER) ? env.AI_DEFAULT_PROVIDER : null;
  return {
    mode,
    provider,
    fallback: String(env.AI_FALLBACK ?? "true").toLowerCase() !== "false",
    ollamaModel: String(env.OLLAMA_MODEL || ollamaConfig(env).model).trim(),
    geminiModel: String(env.GEMINI_MODEL || geminiConfig(env).model).trim(),
  };
}

export function resolveProviderPlan({ mode = "auto", provider = null, fallback = true } = {}) {
  const selected = isAiProvider(provider) ? provider : null;
  if (mode === "local") return ["ollama"];
  if (mode === "cloud") return ["gemini"];
  if (mode === "manual") {
    if (!selected) return [];
    const other = selected === "ollama" ? "gemini" : "ollama";
    return fallback ? [selected, other] : [selected];
  }
  // auto: local first to minimise cloud usage, then cloud when allowed.
  return fallback === false ? ["ollama"] : ["ollama", "gemini"];
}

export function modelForProvider(providerId, models = {}, env = process.env) {
  if (providerId === "ollama") return String(models.ollama || ollamaConfig(env).model).trim();
  if (providerId === "gemini") return String(models.gemini || geminiConfig(env).model).trim();
  return "";
}

function providerConfig(providerId, env) {
  return providerId === "ollama" ? ollamaConfig(env) : geminiConfig(env);
}

async function callProvider(providerId, { prompt, system, model, env, timeoutMs, fetchImpl }) {
  if (providerId === "ollama") {
    return generateOllamaJson({ prompt, system, model, env, timeoutMs, fetchImpl });
  }
  if (providerId === "gemini") {
    return generateGeminiJson({ prompt, system, model, env, timeoutMs, fetchImpl });
  }
  return { ok: false, status: 0, error: "unknown_provider" };
}

function promptHash(prompt, system) {
  return createHash("sha256").update(`${system || ""}\n---\n${prompt || ""}`).digest("hex").slice(0, 32);
}

// Runs one structured AI task. Returns provenance even on failure so callers
// can record what was attempted without guessing.
export async function runAiTask({
  task,
  prompt,
  system = "",
  schema,
  mode = "auto",
  provider = null,
  fallback = true,
  models = {},
  env = process.env,
  cache = true,
  cacheTtlMs = aiCacheTtlMs(env),
  fetchImpl = fetch,
  readCacheImpl = readCache,
  writeCacheImpl = writeCache,
  budgetImpl = consumeProviderBudget,
  providerImpls = {},
  now = Date.now(),
} = {}) {
  if (!AI_TASKS.includes(String(task || ""))) {
    return { ok: false, data: null, task, error: "unknown_task", attempts: [], provider: null, model: null, fallbackUsed: false, cached: false };
  }
  if (!schema) {
    return { ok: false, data: null, task, error: "schema_required", attempts: [], provider: null, model: null, fallbackUsed: false, cached: false };
  }

  const plan = resolveProviderPlan({ mode, provider, fallback });
  if (plan.length === 0) {
    return {
      ok: false,
      data: null,
      task,
      error: "No AI provider is selected. Choose a provider in Settings.",
      attempts: [],
      provider: null,
      model: null,
      fallbackUsed: false,
      cached: false,
    };
  }

  const planSignature = plan.map((id) => `${id}:${modelForProvider(id, models, env)}`).join(">");
  const cacheKey = buildCacheKey("ai", [task, planSignature, promptHash(prompt, system)]);
  if (cache) {
    const hit = await readCacheImpl(cacheKey, now).catch(() => ({ hit: false }));
    if (hit?.hit && hit.payload?.data) {
      return {
        ...hit.payload,
        ok: true,
        task,
        cached: true,
        fallbackUsed: Boolean(hit.payload.fallbackUsed),
      };
    }
  }

  const attempts = [];
  for (const [index, providerId] of plan.entries()) {
    const config = providerConfig(providerId, env);
    const model = modelForProvider(providerId, models, env);
    if (!config.configured) {
      attempts.push({
        provider: providerId,
        model,
        status: "not_configured",
        error: providerId === "gemini" ? "GEMINI_API_KEY is not set." : "OLLAMA_BASE_URL is invalid.",
      });
      continue;
    }

    let lastError = null;
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const budget = budgetImpl(providerId);
      if (!budget?.ok) {
        lastError = providerBudgetMessage(providerId, budget);
        break;
      }
      const call = providerImpls[providerId]
        ? await providerImpls[providerId]({ prompt, system, model, env, fetchImpl })
        : await callProvider(providerId, { prompt, system, model, env, fetchImpl });
      if (!call?.ok) {
        lastError = call?.error || "provider_error";
        if (!TRANSIENT_ERRORS.has(lastError) || attempt === 2) break;
        continue;
      }
      const parsed = parseAndValidateJson(call.text, schema);
      if (parsed.ok) {
        const payload = {
          data: parsed.data,
          provider: providerId,
          providerLabel: AI_PROVIDER_LABELS[providerId],
          model,
          task,
          generatedAt: new Date(now).toISOString(),
          fallbackUsed: index > 0,
          attempts: [...attempts, { provider: providerId, model, status: "ok", attempt }],
        };
        if (cache) {
          await writeCacheImpl(cacheKey, "ai", payload, cacheTtlMs).catch(() => null);
        }
        return { ...payload, ok: true, cached: false };
      }
      lastError = "invalid_json";
      if (attempt === 2) break;
    }
    attempts.push({ provider: providerId, model, status: "failed", error: lastError || "provider_error" });
  }

  return {
    ok: false,
    data: null,
    task,
    error: "No AI provider could complete this request. Check Settings for provider status.",
    attempts,
    provider: null,
    model: null,
    fallbackUsed: plan.length > 1,
    cached: false,
  };
}

export async function aiStatus({ env = process.env, includeHealth = true, fetchImpl = fetch } = {}) {
  const defaults = aiDefaults(env);
  const ollama = ollamaConfig(env);
  const gemini = geminiConfig(env);
  const empty = { ok: false, models: [], error: null };
  const [ollamaHealth, geminiHealth] = includeHealth
    ? await Promise.all([
        listOllamaModels({ env, fetchImpl }),
        gemini.configured ? listGeminiModels({ env, fetchImpl }) : Promise.resolve(empty),
      ])
    : [empty, empty];

  return {
    mode: defaults.mode,
    provider: defaults.provider,
    fallback: defaults.fallback,
    plan: resolveProviderPlan(defaults),
    tasks: AI_TASKS,
    cacheTtlMs: aiCacheTtlMs(env),
    providers: {
      ollama: {
        id: "ollama",
        label: AI_PROVIDER_LABELS.ollama,
        configured: ollama.configured,
        endpoint: ollama.baseUrl,
        defaultModel: defaults.ollamaModel,
        reachable: Boolean(ollamaHealth.ok),
        models: ollamaHealth.models || [],
        error: ollamaHealth.error || null,
        envVars: ["OLLAMA_BASE_URL", "OLLAMA_MODEL", "OLLAMA_THINK"],
      },
      gemini: {
        id: "gemini",
        label: AI_PROVIDER_LABELS.gemini,
        configured: gemini.configured,
        defaultModel: defaults.geminiModel,
        reachable: Boolean(geminiHealth.ok),
        models: geminiHealth.models || [],
        error: geminiHealth.error || null,
        missing: gemini.missing,
        envVars: ["GEMINI_API_KEY", "GEMINI_MODEL"],
      },
    },
    notice: AI_NOTICE,
  };
}
