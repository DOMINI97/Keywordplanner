import { describe, expect, it } from "vitest";
import {
  cacheIsFresh,
  mergeSuggestions,
  rankSuggestions,
  MAX_SUGGESTIONS,
} from "../lib/discovery";
import { generateLocalCombinations } from "../lib/providers/combinations";
import { getProvider, listProviderIds } from "../lib/providers";
import { collectAutocomplete, autocompleteQueries, isAutocompleteMode } from "../lib/providers/googleAutocomplete";
import { normalizeTerm } from "../lib/keywords";

describe("mergeSuggestions", () => {
  it("deduplicates case-insensitively and unions sources and kinds", () => {
    const merged = mergeSuggestions(
      [
        { term: "Running Shoes", source: "google_autocomplete", kind: "related" },
        { term: "running shoes", source: "local_combinations", kind: "long_tail" },
        { term: "running  shoes", source: "google_trends", kind: "trends_top" },
      ],
      { seed: "shoes" },
    );
    expect(merged).toHaveLength(1);
    expect(merged[0].term).toBe("running shoes");
    expect(merged[0].sources).toEqual(["google_autocomplete", "local_combinations", "google_trends"]);
    expect(merged[0].kinds).toEqual(["related", "long_tail", "trends_top"]);
  });

  it("drops the seed itself and invalid terms", () => {
    const merged = mergeSuggestions(
      [
        { term: "best shoes", source: "google_autocomplete", kind: "related" },
        { term: "BEST   SHOES", source: "local_combinations", kind: "long_tail" },
        { term: "x", source: "google_autocomplete", kind: "related" },
        { term: "y".repeat(130), source: "google_autocomplete", kind: "related" },
      ],
      { seed: "best shoes" },
    );
    expect(merged).toHaveLength(0);
  });
});

describe("rankSuggestions", () => {
  it("ranks multi-source suggestions first and caps the list", () => {
    const many = Array.from({ length: MAX_SUGGESTIONS + 20 }, (_, index) => ({
      term: `kw ${String(index).padStart(4, "0")}`,
      sources: ["local_combinations"],
      kinds: ["long_tail"],
    }));
    many[5].sources = ["local_combinations", "google_autocomplete"];
    const ranked = rankSuggestions(many);
    expect(ranked).toHaveLength(MAX_SUGGESTIONS);
    expect(ranked[0].term).toBe("kw 0005");
  });
});

describe("cacheIsFresh", () => {
  it("accepts snapshots inside the TTL and rejects stale or missing ones", () => {
    const now = Date.now();
    expect(cacheIsFresh({ fetchedAt: new Date(now - 1000) }, now)).toBe(true);
    expect(cacheIsFresh({ fetchedAt: new Date(now - 25 * 60 * 60 * 1000) }, now)).toBe(false);
    expect(cacheIsFresh(null, now)).toBe(false);
  });
});

describe("local combinations", () => {
  it("generates normalized, unique long-tail phrases", () => {
    const terms = generateLocalCombinations("running shoes");
    expect(terms.length).toBeGreaterThan(20);
    const normalized = new Set(terms.map((entry) => normalizeTerm(entry.term)));
    expect(normalized.size).toBe(terms.length);
    expect(normalized.has("best running shoes")).toBe(true);
    expect(normalized.has("running shoes near me")).toBe(true);
    for (const entry of terms) expect(entry.kind).toBe("long_tail");
  });
});

describe("provider registry", () => {
  it("exposes the three initial providers and rejects unknown ids", () => {
    expect(listProviderIds()).toEqual(["google_autocomplete", "google_trends", "local_combinations"]);
    expect(getProvider("google_autocomplete")?.label).toMatch(/Autocomplete/);
    expect(getProvider("does_not_exist")).toBeNull();
  });
});

describe("autocomplete expansion", () => {
  it("builds one query per enabled mode and validates modes", () => {
    expect(autocompleteQueries({ seed: "shoes", modes: ["related", "alphabet"] })).toHaveLength(27);
    expect(autocompleteQueries({ seed: "shoes", modes: ["questions"] })).toHaveLength(14);
    expect(isAutocompleteMode("alphabet")).toBe(true);
    expect(isAutocompleteMode("trends")).toBe(false);
  });

  it("fails gracefully when the endpoint is unreachable", async () => {
    const result = await collectAutocomplete({
      seed: "running shoes",
      country: "PK",
      language: "en",
      modes: ["related"],
      baseUrl: "http://127.0.0.1:1/complete/search",
      timeoutMs: 2000,
      spacingMs: 0,
    });
    expect(result.ok).toBe(false);
    expect(result.terms).toEqual([]);
    expect(typeof result.error).toBe("string");
  });
});
