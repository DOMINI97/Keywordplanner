import { describe, expect, it } from "vitest";
import {
  aggregateProviderStatuses,
  mergeSuggestions,
  parseSeeds,
  MAX_BULK_SEEDS,
} from "../lib/discovery";

describe("parseSeeds", () => {
  it("normalizes, deduplicates, and caps bulk seeds", () => {
    const seeds = parseSeeds(["Running Shoes", "running  shoes", "  HIKING   BOOTS ", "x", ""]);
    expect(seeds).toEqual(["running shoes", "hiking boots"]);
  });

  it("splits one seed per line and on commas", () => {
    const seeds = parseSeeds("best laptop\nbudget laptop, cheap laptop");
    expect(seeds).toEqual(["best laptop", "budget laptop", "cheap laptop"]);
  });

  it("caps the seed list at the bulk limit", () => {
    const seeds = parseSeeds(Array.from({ length: 30 }, (_, index) => `seed ${index}`));
    expect(seeds).toHaveLength(MAX_BULK_SEEDS);
  });

  it("rejects an empty seed list with a validation message", () => {
    expect(() => parseSeeds([])).toThrow("Enter a seed keyword between 2 and 80 characters.");
    expect(() => parseSeeds(",,  ")).toThrow("Enter a seed keyword between 2 and 80 characters.");
  });
});

describe("mergeSuggestions with seed attribution", () => {
  it("tracks which seeds produced each term across seeds", () => {
    const merged = mergeSuggestions(
      [
        { term: "best running shoes", source: "google_autocomplete", kind: "related", seed: "running shoes" },
        { term: "best running shoes", source: "local_combinations", kind: "long_tail", seed: "trail running" },
        { term: "trail shoes", source: "local_combinations", kind: "long_tail", seed: "trail running" },
      ],
      { seeds: ["running shoes", "trail running"] },
    );
    const best = merged.find((row) => row.term === "best running shoes");
    expect(best.seeds).toEqual(["running shoes", "trail running"]);
    const trail = merged.find((row) => row.term === "trail shoes");
    expect(trail.seeds).toEqual(["trail running"]);
  });

  it("still drops every seed term itself from the results", () => {
    const merged = mergeSuggestions(
      [
        { term: "running shoes", source: "google_autocomplete", kind: "related", seed: "running shoes" },
        { term: "trail running", source: "google_autocomplete", kind: "related", seed: "trail running" },
        { term: "running gear", source: "google_autocomplete", kind: "related", seed: "running shoes" },
      ],
      { seeds: ["running shoes", "trail running"] },
    );
    expect(merged.map((row) => row.term)).toEqual(["running gear"]);
  });

  it("keeps the single-seed contract (no seeds key when attribution is absent)", () => {
    const merged = mergeSuggestions([{ term: "running gear", source: "google_autocomplete", kind: "related" }], { seed: "shoes" });
    expect(merged[0]).toEqual({ term: "running gear", sources: ["google_autocomplete"], kinds: ["related"] });
  });
});

describe("aggregateProviderStatuses", () => {
  it("summarizes per-seed provider outcomes into one chip per provider", () => {
    const seedStatuses = [
      [
        { id: "google_autocomplete", label: "Google Autocomplete", status: "ok", count: 10 },
        { id: "local_combinations", label: "Local combinations", status: "ok", count: 30 },
      ],
      [
        { id: "google_autocomplete", label: "Google Autocomplete", status: "failed", count: 0, error: "timeout" },
        { id: "local_combinations", label: "Local combinations", status: "cached", count: 30 },
      ],
    ];
    const aggregated = aggregateProviderStatuses(seedStatuses);
    const autocomplete = aggregated.find((entry) => entry.id === "google_autocomplete");
    expect(autocomplete.summary).toBe("1 ok · 1 failed");
    expect(autocomplete.status).toBe("ok");
    const local = aggregated.find((entry) => entry.id === "local_combinations");
    expect(local.summary).toBe("1 ok · 1 cached");
  });

  it("marks a provider failed only when every seed failed", () => {
    const aggregated = aggregateProviderStatuses([
      [{ id: "google_autocomplete", label: "Google Autocomplete", status: "failed", count: 0 }],
      [{ id: "google_autocomplete", label: "Google Autocomplete", status: "failed", count: 0 }],
    ]);
    expect(aggregated[0].status).toBe("failed");
    expect(aggregated[0].summary).toBe("2 failed");
  });
});
