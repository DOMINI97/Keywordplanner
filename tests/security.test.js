import { describe, expect, it, beforeEach } from "vitest";
import { checkRateLimit, resetRateLimits, RATE_LIMITS } from "@/lib/rateLimit";
import { safeErrorMessage, errorStatus, isExpectedValidationMessage } from "@/lib/http";

describe("rate limiting", () => {
  beforeEach(() => {
    resetRateLimits();
  });

  it("allows requests within the window and blocks beyond the limit", () => {
    const bucket = "test_bucket";
    const options = { limit: 3, windowMs: 60_000, now: 1_000_000 };
    expect(checkRateLimit(bucket, options).ok).toBe(true);
    expect(checkRateLimit(bucket, options).ok).toBe(true);
    expect(checkRateLimit(bucket, options).ok).toBe(true);
    const blocked = checkRateLimit(bucket, options);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterMs).toBeGreaterThan(0);
  });

  it("opens a new window after the old one expires", () => {
    const bucket = "test_window";
    const options = { limit: 1, windowMs: 60_000 };
    checkRateLimit(bucket, { ...options, now: 1_000_000 });
    expect(checkRateLimit(bucket, { ...options, now: 1_050_000 }).ok).toBe(false);
    expect(checkRateLimit(bucket, { ...options, now: 1_061_000 }).ok).toBe(true);
  });

  it("defines a limit for every rate-limited bucket", () => {
    for (const [bucket, config] of Object.entries(RATE_LIMITS)) {
      expect(config.limit, bucket).toBeGreaterThan(0);
      expect(config.windowMs, bucket).toBeGreaterThan(0);
    }
  });
});

describe("safe error handling", () => {
  it("passes user-facing validation messages through", () => {
    expect(isExpectedValidationMessage("Choose a supported market.")).toBe(true);
    expect(isExpectedValidationMessage("Provide a keyword.")).toBe(true);
    expect(isExpectedValidationMessage("Collection names must be 2–60 characters.")).toBe(true);
  });

  it("masks database and internal errors", () => {
    const prismaError = new Error("Invalid `prisma.keyword.delete()` invocation");
    expect(safeErrorMessage(prismaError)).toBe("Request failed. Check the server logs for details.");
    const stackLike = new Error("at Object.handler (/app/route.js:1:1)");
    expect(safeErrorMessage(stackLike)).toContain("Check the server logs");
    expect(safeErrorMessage(new Error("Unexpected end of JSON input"))).toContain("Check the server logs");
    expect(safeErrorMessage(new Error("Choose a supported market."))).toBe("Choose a supported market.");
    expect(safeErrorMessage(null, "Fallback message.")).toBe("Fallback message.");
  });

  it("maps validation messages to 400 and internal errors to 503", () => {
    expect(errorStatus("Enter a keyword between 2 and 120 characters.")).toBe(400);
    expect(errorStatus("Invalid `prisma` invocation")).toBe(503);
    expect(errorStatus("Something unexpected")).toBe(503);
  });
});
