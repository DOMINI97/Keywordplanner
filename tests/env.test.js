import { describe, expect, it } from "vitest";
import { validateEnv, resolveDirectUrl } from "../lib/env";

describe("env validation", () => {
  it("rejects missing DATABASE_URL with a clear message", () => {
    expect(() => validateEnv({ VITEST: "1" }, { strict: true })).toThrow(/DATABASE_URL/);
  });

  it("accepts a minimal environment with only DATABASE_URL and defaults DIRECT_URL locally", () => {
    const env = validateEnv({ DATABASE_URL: "postgresql://u@localhost:5432/db" }, { strict: true });
    expect(env.DATABASE_URL).toBe("postgresql://u@localhost:5432/db");
    expect(env.DIRECT_URL).toBe("postgresql://u@localhost:5432/db");
  });

  it("keeps DIRECT_URL unset for pooled Neon URLs so migrations need an explicit value", () => {
    expect(resolveDirectUrl({ DATABASE_URL: "postgresql://u@ep-x-123.eu-central-1.aws.neon.tech/db" })).toBeUndefined();
    expect(resolveDirectUrl({ DATABASE_URL: "postgresql://u@localhost/db", DIRECT_URL: "postgresql://direct" })).toBe("postgresql://direct");
  });

  it("treats provider variables as optional and never invents values", () => {
    const env = validateEnv({ DATABASE_URL: "postgresql://u@localhost/db" }, { strict: true });
    expect(env.GOOGLE_ADS_CUSTOMER_ID ?? "").toBe("");
    expect(env.SERP_EXTERNAL_ENDPOINT ?? "").toBe("");
    expect(env.DATAFORSEO_LOGIN ?? "").toBe("");
    expect(env.DATAFORSEO_API_KEY ?? "").toBe("");
  });

  it("never throws in non-strict (test) mode without configuration", () => {
    expect(() => validateEnv({}, { strict: false })).not.toThrow();
  });
});
