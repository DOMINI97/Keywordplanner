import { beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_PROVIDER_BUDGET,
  PROVIDER_BUDGETS,
  consumeProviderBudget,
  providerBudgetMessage,
  providerBudgetSnapshot,
  resetProviderBudgets,
} from "../lib/providerBudget";

beforeEach(() => resetProviderBudgets());

describe("provider budgets", () => {
  it("allows requests up to the provider limit and denies the next one", () => {
    const { limit, windowMs } = PROVIDER_BUDGETS.google_ads;
    for (let index = 0; index < limit; index += 1) {
      expect(consumeProviderBudget("google_ads", { now: 1000 }).ok).toBe(true);
    }
    const denied = consumeProviderBudget("google_ads", { now: 1000 });
    expect(denied.ok).toBe(false);
    expect(denied.remaining).toBe(0);
    expect(denied.retryAfterMs).toBe(windowMs);
  });

  it("reserves multi-request costs atomically", () => {
    const { limit } = PROVIDER_BUDGETS.google_trends;
    const first = consumeProviderBudget("google_trends", { cost: limit - 1, now: 5000 });
    expect(first.ok).toBe(true);
    expect(first.remaining).toBe(1);
    const denied = consumeProviderBudget("google_trends", { cost: 3, now: 5000 });
    expect(denied.ok).toBe(false);
    // The denied reservation consumed nothing.
    expect(consumeProviderBudget("google_trends", { now: 5000 }).ok).toBe(true);
  });

  it("frees capacity once the sliding window passes", () => {
    const { limit, windowMs } = PROVIDER_BUDGETS.serp_external;
    for (let index = 0; index < limit; index += 1) {
      consumeProviderBudget("serp_external", { now: 10_000 });
    }
    expect(consumeProviderBudget("serp_external", { now: 10_000 }).ok).toBe(false);
    expect(consumeProviderBudget("serp_external", { now: 10_000 + windowMs + 1 }).ok).toBe(true);
  });

  it("falls back to a conservative default for unknown providers", () => {
    for (let index = 0; index < DEFAULT_PROVIDER_BUDGET.limit; index += 1) {
      expect(consumeProviderBudget("mystery_provider", { now: 1 }).ok).toBe(true);
    }
    expect(consumeProviderBudget("mystery_provider", { now: 1 }).ok).toBe(false);
  });

  it("reports honest retry timing and a diagnostics snapshot", () => {
    const denied = consumeProviderBudget("google_search_console", { cost: 99, now: 2000 });
    expect(denied.ok).toBe(false);
    expect(providerBudgetMessage("google_search_console", denied)).toMatch(/Search Console request budget reached/i);
    const snapshot = providerBudgetSnapshot(2000);
    expect(snapshot.find((entry) => entry.provider === "google_search_console")).toMatchObject({
      used: 0,
      remaining: PROVIDER_BUDGETS.google_search_console.limit,
    });
  });

  it("reset clears every provider window", () => {
    consumeProviderBudget("google_ads", { cost: 99, now: 1 });
    consumeProviderBudget("google_autocomplete", { cost: 99, now: 1 });
    resetProviderBudgets();
    expect(consumeProviderBudget("google_ads", { now: 1 }).ok).toBe(true);
    expect(consumeProviderBudget("google_autocomplete", { now: 1 }).ok).toBe(true);
  });
});
