import { z } from "zod";

// Typed, fail-fast environment validation. DATABASE_URL is the only required
// variable; every provider integration stays optional and degrades honestly.
// Secrets are never logged and never sent to the client.
const envSchema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  DIRECT_URL: z.string().optional().or(z.literal("")),
  NEXT_PUBLIC_APP_URL: z.string().url().optional().or(z.literal("")),
  AUTH_URL: z.string().optional().or(z.literal("")),
  AUTH_SECRET: z.string().optional().or(z.literal("")),
  AUTH_GOOGLE_ID: z.string().optional().or(z.literal("")),
  AUTH_GOOGLE_SECRET: z.string().optional().or(z.literal("")),
  AUTH_RESEND_KEY: z.string().optional().or(z.literal("")),
  TRUST_PROXY: z.string().optional().or(z.literal("")),
  APP_ACCESS_TOKEN: z.string().optional().or(z.literal("")),
  CRON_SECRET: z.string().optional().or(z.literal("")),
  ENCRYPTION_KEY: z.string().optional().or(z.literal("")),
  UPSTASH_REDIS_REST_URL: z.string().optional().or(z.literal("")),
  UPSTASH_REDIS_REST_TOKEN: z.string().optional().or(z.literal("")),
  GOOGLE_ADS_CUSTOMER_ID: z.string().optional().or(z.literal("")),
  GOOGLE_ADS_CLIENT_ID: z.string().optional().or(z.literal("")),
  GOOGLE_ADS_CLIENT_SECRET: z.string().optional().or(z.literal("")),
  GOOGLE_ADS_REFRESH_TOKEN: z.string().optional().or(z.literal("")),
  GOOGLE_ADS_LOGIN_CUSTOMER_ID: z.string().optional().or(z.literal("")),
  GSC_CLIENT_ID: z.string().optional().or(z.literal("")),
  GSC_CLIENT_SECRET: z.string().optional().or(z.literal("")),
  GSC_REFRESH_TOKEN: z.string().optional().or(z.literal("")),
  GSC_SITE_URL: z.string().optional().or(z.literal("")),
  SERP_EXTERNAL_ENDPOINT: z.string().optional().or(z.literal("")),
  SERP_EXTERNAL_API_KEY: z.string().optional().or(z.literal("")),
  DATAFORSEO_LOGIN: z.string().optional().or(z.literal("")),
  DATAFORSEO_PASSWORD: z.string().optional().or(z.literal("")),
  DATAFORSEO_API_KEY: z.string().optional().or(z.literal("")),
  TRENDS_API_URL: z.string().optional().or(z.literal("")),
  TRENDS_API_KEY: z.string().optional().or(z.literal("")),
  // Hybrid AI research. Every AI setting is optional; the app degrades to
  // internal rules when no provider is reachable.
  AI_PROVIDER_MODE: z.string().optional().or(z.literal("")),
  AI_DEFAULT_PROVIDER: z.string().optional().or(z.literal("")),
  AI_FALLBACK: z.string().optional().or(z.literal("")),
  AI_CACHE_TTL_MS: z.string().optional().or(z.literal("")),
  OLLAMA_BASE_URL: z.string().optional().or(z.literal("")),
  OLLAMA_MODEL: z.string().optional().or(z.literal("")),
  OLLAMA_TIMEOUT_MS: z.string().optional().or(z.literal("")),
  OLLAMA_THINK: z.string().optional().or(z.literal("")),
  GEMINI_API_KEY: z.string().optional().or(z.literal("")),
  GOOGLE_GENERATIVE_AI_API_KEY: z.string().optional().or(z.literal("")),
  GEMINI_MODEL: z.string().optional().or(z.literal("")),
  GEMINI_TIMEOUT_MS: z.string().optional().or(z.literal("")),
  GEMINI_API_BASE_URL: z.string().optional().or(z.literal("")),
  RESEARCH_MAX_KEYWORDS: z.string().optional().or(z.literal("")),
  RESEARCH_GOOGLE_ADS_TERMS: z.string().optional().or(z.literal("")),
  RESEARCH_CACHE_TTL_MS: z.string().optional().or(z.literal("")),
});

// Local development convenience: when only a local Postgres runs, DIRECT_URL
// defaults to DATABASE_URL so `prisma migrate` keeps working without config.
// Neon hosts (pooled URLs) must set DIRECT_URL explicitly for migrations.
export function resolveDirectUrl(env) {
  if (env.DIRECT_URL) return env.DIRECT_URL;
  if (env.DATABASE_URL && !/neon\.tech|pooler\./.test(env.DATABASE_URL)) {
    return env.DATABASE_URL;
  }
  return undefined;
}

// In unit tests without a database the whole suite must stay importable, so
// validation is non-strict there and database-dependent tests skip as before.
// In the real server, a missing required variable fails startup immediately.
export function validateEnv(source = process.env, { strict = !source.VITEST } = {}) {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const missing = [
      ...new Set(result.error.issues.filter((issue) => issue.path.length > 0 && String(issue.message).includes("required")).map((issue) => issue.path.join("."))),
    ];
    if (strict || missing.length > 0) {
      const message = `Missing or invalid environment variables: ${missing.join(", ") || result.error.message}. Copy .env.example to .env and fill in every required value.`;
      if (strict) throw new Error(message);
    }
    return { ...source, ...Object.fromEntries(result.success ? Object.entries(result.data) : []) };
  }
  const directUrl = resolveDirectUrl(result.data);
  return { ...result.data, DIRECT_URL: directUrl || "" };
}

export const validatedEnv = validateEnv();
