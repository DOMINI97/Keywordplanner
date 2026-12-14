import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { extractJson, parseAndValidateJson } from "../lib/ai/json";
import {
  aiDefaults,
  resolveProviderPlan,
  runAiTask,
} from "../lib/ai/ai-manager";
import { validateAiPreferenceInput } from "../lib/ai/preferences";
import {
  buildKeywordGenerationPrompt,
  keywordGenerationSchema,
  sanitizeKeywordGeneration,
} from "../lib/ai/prompts/keyword-generation";
import {
  buildSearchIntentPrompt,
  sanitizeSearchIntent,
  searchIntentSchema,
} from "../lib/ai/prompts/search-intent";
import {
  buildKeywordClusteringPrompt,
  keywordClusteringSchema,
  sanitizeKeywordClustering,
} from "../lib/ai/prompts/keyword-clustering";

function memoryCache() {
  const store = new Map();
  return {
    store,
    readCacheImpl: async (key, now = Date.now()) => {
      const row = store.get(key);
      if (!row || row.expiresAt <= now) return { hit: false };
      return { hit: true, payload: row.payload, expiresAt: row.expiresAt };
    },
    writeCacheImpl: async (key, provider, payload, ttlMs) => {
      store.set(key, { provider, payload, expiresAt: Date.now() + ttlMs });
      return new Date(Date.now() + ttlMs);
    },
  };
}

const schema = z.object({ value: z.string().min(1) });
const prompt = { prompt: "Return a value", system: "Test" };

function task(overrides = {}) {
  return {
    task: "search-intent",
    prompt: prompt.prompt,
    system: prompt.system,
    schema,
    mode: "auto",
    provider: null,
    fallback: true,
    cache: true,
    env: { GEMINI_API_KEY: "test-key", OLLAMA_BASE_URL: "http://127.0.0.1:11434" },
    cacheTtlMs: 60_000,
    readCacheImpl: async () => ({ hit: false }),
    writeCacheImpl: async () => null,
    budgetImpl: () => ({ ok: true }),
    ...overrides,
  };
}

describe("AI JSON extraction", () => {
  it("accepts plain, fenced and prose-wrapped JSON", () => {
    expect(extractJson('{"value":"a"}')).toEqual({ value: "a" });
    expect(extractJson('```json\n{"value":"b"}\n```')).toEqual({ value: "b" });
    expect(extractJson('Here is the result: {"value":"c"} thanks')).toEqual({ value: "c" });
  });

  it("rejects invalid JSON and reports schema issues", () => {
    expect(extractJson("not json")).toBeNull();
    const result = parseAndValidateJson('{"value":""}', schema);
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/Invalid structured response/);
  });
});

describe("AI provider plan", () => {
  it("uses local first in auto mode and honours fallback", () => {
    expect(resolveProviderPlan({ mode: "auto", fallback: true })).toEqual(["ollama", "gemini"]);
    expect(resolveProviderPlan({ mode: "auto", fallback: false })).toEqual(["ollama"]);
  });

  it("never crosses local/cloud boundaries unless manual fallback is enabled", () => {
    expect(resolveProviderPlan({ mode: "local" })).toEqual(["ollama"]);
    expect(resolveProviderPlan({ mode: "cloud" })).toEqual(["gemini"]);
    expect(resolveProviderPlan({ mode: "manual", provider: "gemini", fallback: false })).toEqual(["gemini"]);
    expect(resolveProviderPlan({ mode: "manual", provider: "gemini", fallback: true })).toEqual(["gemini", "ollama"]);
    expect(resolveProviderPlan({ mode: "manual", provider: null, fallback: true })).toEqual([]);
  });
});

describe("AI manager", () => {
  it("falls back to the cloud provider when Ollama is unreachable and records the switch", async () => {
    const result = await runAiTask(task({
      providerImpls: {
        ollama: async () => ({ ok: false, error: "unreachable" }),
        gemini: async () => ({ ok: true, text: '{"value":"from-gemini"}' }),
      },
    }));
    expect(result.ok).toBe(true);
    expect(result.provider).toBe("gemini");
    expect(result.fallbackUsed).toBe(true);
    expect(result.data.value).toBe("from-gemini");
    expect(result.attempts[0]).toMatchObject({ provider: "ollama", status: "failed", error: "unreachable" });
  });

  it("does not call Gemini in local-only mode", async () => {
    const gemini = vi.fn(async () => ({ ok: true, text: '{"value":"should-not-run"}' }));
    const result = await runAiTask(task({
      mode: "local",
      providerImpls: {
        ollama: async () => ({ ok: false, error: "timeout" }),
        gemini,
      },
    }));
    expect(result.ok).toBe(false);
    expect(gemini).not.toHaveBeenCalled();
    expect(result.attempts.every((attempt) => attempt.provider === "ollama")).toBe(true);
  });

  it("rejects malformed structured responses and falls back", async () => {
    const result = await runAiTask(task({
      providerImpls: {
        ollama: async () => ({ ok: true, text: "not json" }),
        gemini: async () => ({ ok: true, text: '{"value":"valid"}' }),
      },
    }));
    expect(result.ok).toBe(true);
    expect(result.provider).toBe("gemini");
  });

  it("caches a successful task and returns recorded provenance", async () => {
    const cache = memoryCache();
    const ollama = vi.fn(async () => ({ ok: true, text: '{"value":"cached"}' }));
    const base = task({
      readCacheImpl: cache.readCacheImpl,
      writeCacheImpl: cache.writeCacheImpl,
      providerImpls: { ollama, gemini: async () => ({ ok: false, error: "unreachable" }) },
    });
    const first = await runAiTask(base);
    const second = await runAiTask(base);
    expect(first.cached).toBe(false);
    expect(second.cached).toBe(true);
    expect(second.provider).toBe("ollama");
    expect(second.data.value).toBe("cached");
    expect(ollama).toHaveBeenCalledTimes(1);
  });

  it("reports a clear failure when no provider is configured", async () => {
    const result = await runAiTask(task({
      mode: "cloud",
      env: {},
      providerImpls: {},
    }));
    expect(result.ok).toBe(false);
    expect(result.attempts[0]).toMatchObject({ provider: "gemini", status: "not_configured" });
  });
});

describe("AI prompt schemas", () => {
  it("keeps valid keyword-generation output and drops the seed, duplicates and invalid entries", () => {
    const result = sanitizeKeywordGeneration({
      keywords: [
        { keyword: "Best Running Shoes", type: "comparison", intent: "commercial", rationale: "reason" },
        { keyword: "best running shoes", type: "related" },
        { keyword: "best running shoes", type: "comparison" },
        { keyword: "  how to clean running shoes ", type: "question", intent: "informational" },
      ],
      topics: [{ name: "running", keywords: ["best running shoes"] }],
    }, { seed: "best running shoes", maxKeywords: 10 });
    expect(result.keywords.map((entry) => entry.keyword)).toEqual(["how to clean running shoes"]);
    expect(result.keywords[0]).toMatchObject({ type: "question", intent: "informational" });
    expect(result.topics).toHaveLength(1);
  });

  it("validates the documented prompt/schema pair", () => {
    const built = buildKeywordGenerationPrompt({ seed: "shoes", country: "US", language: "en", maxKeywords: 5 });
    expect(built.prompt).toMatch(/JSON shape/);
    expect(keywordGenerationSchema.safeParse({ keywords: [{ keyword: "shoes" }] }).success).toBe(true);
  });

  it("filters intent and clustering output to the supplied terms", () => {
    const intent = sanitizeSearchIntent({
      results: [
        { keyword: "buy shoes", intent: "transactional", confidence: "high" },
        { keyword: "not supplied", intent: "commercial", confidence: "high" },
        { keyword: "buy shoes", intent: "informational", confidence: "low" },
      ],
    }, { terms: ["buy shoes"] });
    expect([...intent.keys()]).toEqual(["buy shoes"]);
    expect(intent.get("buy shoes").intent).toBe("transactional");

    const clusters = sanitizeKeywordClustering({
      clusters: [
        { name: "buying", keywords: ["buy shoes", "not supplied"] },
        { name: "empty", keywords: ["not supplied"] },
      ],
    }, { terms: ["buy shoes"] });
    expect(clusters).toHaveLength(1);
    expect(clusters[0].keywords).toEqual(["buy shoes"]);
  });

  it("builds the intent and clustering prompts with allowed labels", () => {
    expect(buildSearchIntentPrompt({ terms: ["buy shoes"] }).system).toMatch(/transactional/);
    expect(buildKeywordClusteringPrompt({ terms: ["buy shoes"] }).prompt).toMatch(/JSON shape/);
    expect(searchIntentSchema.safeParse({ results: [{ keyword: "xy", intent: "informational" }] }).success).toBe(true);
    expect(keywordClusteringSchema.safeParse({ clusters: [{ name: "xy", keywords: ["yz"] }] }).success).toBe(true);
  });
});

describe("AI preference validation", () => {
  it("requires a provider for manual mode", () => {
    expect(() => validateAiPreferenceInput({ mode: "manual", provider: null })).toThrow(/provider/i);
  });

  it("rejects unsupported modes and unsafe model strings", () => {
    expect(() => validateAiPreferenceInput({ mode: "unknown" })).toThrow(/mode/i);
    expect(() => validateAiPreferenceInput({ mode: "auto", ollamaModel: "../../etc/passwd" })).toThrow(/model/i);
  });

  it("accepts a valid preference and applies env defaults", () => {
    const result = validateAiPreferenceInput({
      mode: "manual",
      provider: "gemini",
      geminiModel: "gemini-2.5-flash",
      fallback: false,
    }, { AI_FALLBACK: "true" });
    expect(result).toMatchObject({ mode: "manual", provider: "gemini", fallback: false });
    expect(aiDefaults({}).mode).toBe("auto");
  });
});
