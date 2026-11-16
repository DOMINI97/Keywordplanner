import { describe, expect, it } from "vitest";
import {
  estimateSearchVolume,
  interestVolumeBand,
  estimateMethodology,
  INTEREST_VOLUME_BANDS,
  ESTIMATE_NOTICE,
} from "../lib/estimate";

const interestRow = (value, capturedAt = "2026-11-10T00:00:00.000Z", source = "third_party") => ({
  metricKind: "interest_index",
  source,
  provider: "google_trends",
  value,
  textValue: null,
  capturedAt,
});

describe("interestVolumeBand", () => {
  it("maps interest levels onto wide, monotonic, overlapping bands", () => {
    expect(interestVolumeBand(2)).toMatchObject({ minVolume: 0, maxVolume: 100 });
    expect(interestVolumeBand(50)).toMatchObject({ minVolume: 5000, maxVolume: 50000 });
    expect(interestVolumeBand(100)).toMatchObject({ minVolume: 50000, maxVolume: 1000000 });
  });

  it("bands never leave gaps and stay ordered", () => {
    for (let interest = 1; interest <= 100; interest += 1) {
      expect(interestVolumeBand(interest), `interest ${interest}`).not.toBeNull();
    }
    const midpoints = INTEREST_VOLUME_BANDS.map((band) => (band.minVolume + band.maxVolume) / 2);
    expect(midpoints).toEqual([...midpoints].sort((a, b) => a - b));
  });

  it("returns nothing for zero or invalid interest — no guess exists", () => {
    expect(interestVolumeBand(0)).toBeNull();
    expect(interestVolumeBand(-5)).toBeNull();
    expect(interestVolumeBand("not a number")).toBeNull();
  });
});

describe("estimateSearchVolume", () => {
  it("produces a labelled range with methodology, confidence, and provenance", () => {
    const estimate = estimateSearchVolume([interestRow(30, "2026-11-10T00:00:00.000Z")], { now: Date.parse("2026-11-10T12:00:00.000Z") });
    expect(estimate.state).toBe("estimated");
    expect(estimate.range).toEqual({ min: 500, max: 5000 });
    expect(estimate.midpoint).toBe(2750);
    expect(estimate.confidence).toBe("very_low");
    expect(estimate.methodology).toContain("interest index 30");
    expect(estimate.inputs[0]).toMatchObject({ metricKind: "interest_index", value: 30, source: "third_party", capturedAt: "2026-11-10T00:00:00.000Z", stale: false });
    expect(estimate.estimatedAt).toBe("2026-11-10T12:00:00.000Z");
    expect(estimate.notice).toBe(ESTIMATE_NOTICE);
  });

  it("uses the freshest interest row as its single input", () => {
    const estimate = estimateSearchVolume([interestRow(30, "2026-01-01"), interestRow(60, "2026-06-01")]);
    expect(estimate.inputs[0].value).toBe(60);
    expect(estimate.range).toEqual({ min: 5000, max: 50000 });
  });

  it("flags stale input data instead of hiding it", () => {
    const estimate = estimateSearchVolume([interestRow(30, "2020-01-01")]);
    expect(estimate.stale).toBe(true);
    expect(estimate.inputs[0].stale).toBe(true);
  });

  it("refuses to estimate without stored interest or with interest 0", () => {
    const empty = estimateSearchVolume([]);
    expect(empty.state).toBe("insufficient_data");
    expect(empty.range).toBeNull();
    expect(empty.message).toMatch(/Search volume unavailable/);
    const zero = estimateSearchVolume([interestRow(0)]);
    expect(zero.state).toBe("insufficient_data");
    expect(zero.message).toMatch(/Search volume unavailable/);
  });

  it("ignores rows of other metric kinds", () => {
    const estimate = estimateSearchVolume([{ metricKind: "search_volume", source: "internal", value: 999, capturedAt: "2026-06-01" }]);
    expect(estimate.state).toBe("insufficient_data");
  });
});

describe("estimateMethodology", () => {
  it("explains the calibration in plain language", () => {
    const text = estimateMethodology({ interest: 30, band: { minVolume: 500, maxVolume: 5000 } });
    expect(text).toContain("0–100 relative rank");
    expect(text).toContain("500–5000/month");
    expect(text).toContain("very low");
  });
});
