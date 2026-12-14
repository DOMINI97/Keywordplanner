import { trendsRoute } from "@/lib/trendsRoute";
import { trendsServiceHealth } from "@/lib/trendsService";
import { TRENDS_MARKETS, TRENDS_TIMEFRAMES } from "@/lib/trendsMarkets";

export const GET = trendsRoute(async () => {
  const health = await trendsServiceHealth();
  return {
    ok: Boolean(health.ok),
    configured: Boolean(health.configured),
    service: health,
    provider: health.provider || null,
    source: health.source || null,
    experimental: Boolean(health.experimental),
    notice:
      "Google Trends has no public official API. This module uses PyTrends (unofficial, experimental) unless an authorized endpoint is configured. Values are relative indices (0–100), never search volume.",
    markets: TRENDS_MARKETS,
    timeframes: TRENDS_TIMEFRAMES,
  };
}, { bucket: "trends_lookup", fallback: "Trends service health check failed." });
