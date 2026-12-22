import { beforeEach, describe, expect, it } from "vitest";
import {
  generateOllamaJson,
  modelSupportsThinking,
  ollamaConfig,
  parseOllamaModels,
  resetOllamaCapabilityCache,
} from "../lib/ai/providers/ollama";

const env = { OLLAMA_BASE_URL: "http://127.0.0.1:11434", OLLAMA_MODEL: "test-model" };

function stubFetch({ capabilities = ["completion"], failProbe = false } = {}) {
  const generateBodies = [];
  const fetchImpl = async (url, init) => {
    if (String(url).endsWith("/api/show")) {
      if (failProbe) throw new TypeError("probe failed");
      return { ok: true, status: 200, json: async () => ({ capabilities }) };
    }
    if (String(url).endsWith("/api/generate")) {
      generateBodies.push(JSON.parse(init.body));
      return { ok: true, status: 200, json: async () => ({ response: '{"value":"ok"}' }) };
    }
    throw new Error(`unexpected URL ${url}`);
  };
  return { fetchImpl, generateBodies };
}

describe("Ollama provider", () => {
  beforeEach(() => {
    resetOllamaCapabilityCache();
  });

  it("validates the configured endpoint and parses model names", () => {
    expect(ollamaConfig(env)).toMatchObject({ configured: true, baseUrl: "http://127.0.0.1:11434" });
    expect(ollamaConfig({ OLLAMA_BASE_URL: "not a url" }).configured).toBe(false);
    expect(parseOllamaModels({ models: [{ name: "b:latest" }, { name: "a:latest" }] })).toEqual(["a:latest", "b:latest"]);
  });

  it("disables thinking for thinking-capable models by default", async () => {
    const { fetchImpl, generateBodies } = stubFetch({ capabilities: ["completion", "thinking"] });
    const result = await generateOllamaJson({ prompt: "Return JSON", env, model: "qwen3:test", fetchImpl });
    expect(result.ok).toBe(true);
    expect(generateBodies).toHaveLength(1);
    expect(generateBodies[0].think).toBe(false);
    expect(generateBodies[0].format).toBe("json");
  });

  it("omits think for models without the thinking capability", async () => {
    const { fetchImpl, generateBodies } = stubFetch({ capabilities: ["completion"] });
    const result = await generateOllamaJson({ prompt: "Return JSON", env, model: "llama-test:test", fetchImpl });
    expect(result.ok).toBe(true);
    expect("think" in generateBodies[0]).toBe(false);
  });

  it("allows thinking when OLLAMA_THINK=true", async () => {
    const { fetchImpl, generateBodies } = stubFetch({ capabilities: ["completion", "thinking"] });
    const result = await generateOllamaJson({
      prompt: "Return JSON",
      env: { ...env, OLLAMA_THINK: "true" },
      model: "qwen3:think-test",
      fetchImpl,
    });
    expect(result.ok).toBe(true);
    expect("think" in generateBodies[0]).toBe(false);
  });

  it("still generates when the capability probe fails", async () => {
    const { fetchImpl, generateBodies } = stubFetch({ failProbe: true });
    const result = await generateOllamaJson({ prompt: "Return JSON", env, model: "probe-fail:test", fetchImpl });
    expect(result.ok).toBe(true);
    expect(generateBodies).toHaveLength(1);
    expect("think" in generateBodies[0]).toBe(false);
  });

  it("caches capability detection per endpoint and model", async () => {
    let probeCalls = 0;
    const fetchImpl = async (url) => {
      probeCalls += 1;
      if (String(url).endsWith("/api/show")) {
        return { ok: true, status: 200, json: async () => ({ capabilities: ["thinking"] }) };
      }
      return { ok: true, status: 200, json: async () => ({ response: "{}" }) };
    };
    expect(await modelSupportsThinking({ model: "qwen3:cached", baseUrl: "http://x", fetchImpl })).toBe(true);
    expect(await modelSupportsThinking({ model: "qwen3:cached", baseUrl: "http://x", fetchImpl })).toBe(true);
    expect(probeCalls).toBe(1);
  });
});
