import { describe, expect, it } from "vitest";
import { MAX_NOTE_LENGTH, MAX_TAGS, normalizeNote, normalizeTags } from "../lib/projects";

describe("project keyword metadata: notes", () => {
  it("trims notes and stores empty notes as null", () => {
    expect(normalizeNote("  research angle  ")).toBe("research angle");
    expect(normalizeNote("")).toBeNull();
    expect(normalizeNote(undefined)).toBeNull();
  });

  it("rejects notes above the limit", () => {
    expect(() => normalizeNote("x".repeat(MAX_NOTE_LENGTH + 1))).toThrow(/characters or fewer/i);
  });
});

describe("project keyword metadata: tags", () => {
  it("normalizes, trims and de-duplicates tags from a comma-separated string", () => {
    expect(normalizeTags(" Quick Win, quick   win , Content Idea ,")).toEqual(["quick win", "content idea"]);
  });

  it("accepts an array and preserves first-seen order", () => {
    expect(normalizeTags(["Buyer Intent", "buyer intent", "local"])).toEqual(["buyer intent", "local"]);
  });

  it("rejects invalid characters and over-long tags", () => {
    expect(() => normalizeTags("ok, !!!")).toThrow(/letters, numbers/i);
    expect(() => normalizeTags("x".repeat(41))).toThrow(/characters or fewer/i);
  });

  it("caps the number of tags per keyword", () => {
    const tooMany = Array.from({ length: MAX_TAGS + 1 }, (_, index) => `tag ${index}`);
    expect(() => normalizeTags(tooMany)).toThrow(new RegExp(`at most ${MAX_TAGS} tags`, "i"));
  });

  it("returns an empty list for empty input so tags can be cleared", () => {
    expect(normalizeTags("")).toEqual([]);
    expect(normalizeTags([])).toEqual([]);
  });
});
