import { describe, expect, it } from "vitest";
import { classifyIntent } from "../lib/intelligence/intent";
import { calculateDifficulty } from "../lib/intelligence/difficulty";
import { calculateOpportunity } from "../lib/intelligence/opportunity";
import { analyzeLongtail } from "../lib/intelligence/longtail";
import { clusterKeywords } from "../lib/intelligence/clustering";

describe("intent classification", () => {
  it("classifies known examples", () => {
    expect(classifyIntent("buy running shoes online").label).toBe("transactional");
    expect(classifyIntent("nike official site").label).toBe("navigational");
    expect(classifyIntent("best running shoes 2026").label).toBe("commercial");
    expect(classifyIntent("how to clean running shoes").label).toBe("informational");
  });

  it("handles edge cases transparently", () => {
    const bare = classifyIntent("running shoes");
    expect(bare.label).toBe("unclassified");
    expect(bare.matchedRules).toEqual([]);

    expect(classifyIntent("iPhone vs Samsung").label).toBe("commercial");
    expect(classifyIntent("keywordlab.com").label).toBe("navigational");
    expect(classifyIntent("cheap flights booking price").label).toBe("transactional");
    expect(classifyIntent("what is the difference between java and python").label).toBe("informational");
    expect(classifyIntent("").label).toBe("unclassified");
  });

  it("reports the rules it matched", () => {
    const result = classifyIntent("best running shoes reviews");
    expect(result.label).toBe("commercial");
    expect(result.matchedRules).toEqual(expect.arrayContaining(["best", "reviews"]));
  });
});

describe("keyword difficulty", () => {
  const serpFixture = (exactTitleCount, host = "shoestore.com") =>
    Array.from({ length: 10 }, (_, index) => ({
      rank: index + 1,
      url: `https://${index < 4 ? host : `site${index}.com`}/page-${index}`,
      title: index < exactTitleCount ? "best running shoes - shop now" : `other article ${index}`,
      snippet: "snippet text",
    }));

  it("returns insufficient data without stored SERP results", () => {
    const result = calculateDifficulty("best running shoes", { serpResults: [] });
    expect(result.state).toBe("insufficient_data");
    expect(result.score).toBeNull();
    expect(result.missing).toContain("serp_results");
  });

  it("scores SERP composition in a bounded range (limited state)", () => {
    const hard = calculateDifficulty("best running shoes", { serpResults: serpFixture(10) });
    const easy = calculateDifficulty("best running shoes", { serpResults: serpFixture(0, "mixed") });
    expect(hard.state).toBe("limited");
    expect(hard.score).toBeGreaterThanOrEqual(0);
    expect(hard.score).toBeLessThanOrEqual(100);
    expect(hard.score).toBeGreaterThan(easy.score);
    expect(hard.note).toMatch(/backlink/i);
  });

  it("uses real backlink data only when supplied (full state)", () => {
    const result = calculateDifficulty("best running shoes", {
      serpResults: serpFixture(5),
      backlinks: { referringDomains: 5000, backlinks: 50000 },
    });
    expect(result.state).toBe("full");
    expect(result.score).toBeGreaterThan(0);
  });
});

describe("opportunity score", () => {
  it("refuses to score without real search volume", () => {
    const result = calculateOpportunity({ intent: "transactional" });
    expect(result.state).toBe("insufficient_data");
    expect(result.score).toBeNull();
    expect(result.missing).toContain("search_volume");
  });

  it("scores known examples within bounds and explains them", () => {
    const high = calculateOpportunity({ searchVolume: 50000, competitionIndex: 10, intent: "transactional" });
    const low = calculateOpportunity({ searchVolume: 50, competition: "HIGH", intent: "navigational" });
    expect(high.score).toBeGreaterThan(low.score);
    expect(high.score).toBeLessThanOrEqual(100);
    expect(high.explanations.join(" ")).toMatch(/volume/i);
    expect(high.breakdown.volume.weight).toBeCloseTo(0.5, 1);
  });

  it("respects custom weights", () => {
    const weighted = calculateOpportunity({ searchVolume: 1000, competitionIndex: 50, intent: "informational" }, { weights: { volume: 1, competition: 0, intent: 0 } });
    expect(weighted.score).toBe(Math.round(weighted.breakdown.volume.points));
  });

  it("scores from a labelled volume estimate instead of refusing, and says so", () => {
    const estimate = {
      state: "estimated",
      range: { min: 500, max: 5000 },
      midpoint: 2750,
      confidence: "very_low",
    };
    const result = calculateOpportunity({ intent: "informational", competitionIndex: 40, volumeEstimate: estimate });
    expect(result.state).toBe("estimated");
    expect(result.score).not.toBeNull();
    expect(result.estimateSource).toBe("google_trends_calibration");
    expect(result.estimateConfidence).toBe("very_low");
    expect(result.explanations.join(" ")).toMatch(/ESTIMATE/i);
    expect(result.explanations.join(" ")).toMatch(/not verified volume/);
  });

  it("still refuses when the estimate is unusable (insufficient data)", () => {
    const result = calculateOpportunity({
      intent: "transactional",
      volumeEstimate: { state: "insufficient_data", midpoint: null, range: null, confidence: null },
    });
    expect(result.state).toBe("insufficient_data");
    expect(result.score).toBeNull();
  });
});

describe("clustering", () => {
  const terms = [
    "best running shoes",
    "best running shoe",
    "running shoes for flat feet",
    "buy running shoes",
    "how to clean running shoes",
    "laptop price",
  ];

  it("never places a keyword in duplicate clusters", () => {
    for (const mode of ["exact", "phrase", "topic", "intent"]) {
      const groups = clusterKeywords(terms, mode);
      const seen = new Map();
      for (const group of groups) {
        for (const term of group.terms) {
          expect(seen.has(term)).toBe(false);
          seen.set(term, group.label);
        }
      }
      expect(seen.size).toBe(new Set(terms.map((term) => term.toLowerCase())).size);
    }
  });

  it("groups singular/plural variants together with phrase clustering", () => {
    const groups = clusterKeywords(["best running shoes", "best running shoe", "laptop price"], "phrase");
    const shoeGroup = groups.find((group) => group.terms.includes("best running shoes"));
    expect(shoeGroup.terms).toContain("best running shoe");
  });

  it("keeps unrelated topics in separate phrase clusters", () => {
    const groups = clusterKeywords(
      ["laptop price", "buy laptop online", "best running shoes", "running shoes for flat feet"],
      "phrase",
    );
    const laptopGroup = groups.find((group) => group.terms.includes("laptop price"));
    const shoeGroup = groups.find((group) => group.terms.includes("best running shoes"));
    expect(laptopGroup.terms).toContain("buy laptop online");
    expect(laptopGroup.terms).not.toContain("best running shoes");
    expect(shoeGroup.terms).toContain("running shoes for flat feet");
    expect(shoeGroup.terms).not.toContain("laptop price");
  });

  it("groups by intent with intent mode", () => {
    const groups = clusterKeywords(["buy shoes", "how to run", "best laptops"], "intent");
    const buy = groups.find((group) => group.label === "transactional");
    expect(buy.terms).toContain("buy shoes");
  });

  it("deduplicates exact keywords", () => {
    const groups = clusterKeywords(["best running shoes", "Best   Running   Shoes"], "exact");
    expect(groups).toHaveLength(1);
  });
});

describe("long-tail analysis", () => {
  it("flags specific, intent-bearing phrases", () => {
    const result = analyzeLongtail("best running shoes for flat feet under 100");
    expect(result.isLongtail).toBe(true);
    expect(result.specificity).toBeGreaterThanOrEqual(60);
    expect(result.modifiers).toContain("for");
  });

  it("rejects short generic terms", () => {
    expect(analyzeLongtail("shoes").isLongtail).toBe(false);
  });

  it("flags lower volume only with real volume data", () => {
    expect(analyzeLongtail("best running shoes for flat feet", { searchVolume: 500, headVolume: 50000 }).lowerVolume).toBe(true);
    expect(analyzeLongtail("best running shoes for flat feet").lowerVolume).toBeNull();
  });
});
