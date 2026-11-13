import { describe, expect, it } from "vitest";
import { chunkTerms, CLIENT_BATCH_SIZE } from "@/lib/chunk";

describe("chunkTerms", () => {
  it("splits term lists into server-sized batches of at most 50", () => {
    const terms = Array.from({ length: 130 }, (_, index) => `term ${index}`);
    const chunks = chunkTerms(terms);
    expect(chunks).toHaveLength(3);
    expect(chunks[0]).toHaveLength(CLIENT_BATCH_SIZE);
    expect(chunks[2]).toHaveLength(30);
    expect(chunks.flat()).toEqual(terms);
  });

  it("returns an empty list for empty or invalid input without throwing", () => {
    expect(chunkTerms([])).toEqual([]);
    expect(chunkTerms(undefined)).toEqual([]);
    expect(chunkTerms("not an array")).toEqual([]);
  });

  it("respects a custom batch size", () => {
    expect(chunkTerms([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });
});
