import { NextResponse } from "next/server";
import { fetchTermMetrics } from "@/lib/metrics";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";

export async function POST(request) {
  const limit = checkRateLimit("metrics_fetch", RATE_LIMITS.metrics_fetch);
  if (!limit.ok) {
    return NextResponse.json({ error: `Too many metrics requests. Try again in ${Math.ceil(limit.retryAfterMs / 1000)}s.` }, { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } });
  }
  try {
    const body = await request.json();
    const result = await fetchTermMetrics({
      terms: body.terms,
      country: body.country,
      language: body.language,
      providers: body.providers,
    });
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not fetch metrics.";
    const status = message.startsWith("Provide") || message.startsWith("Choose") || message.startsWith("Fetch") ? 400 : 503;
    return NextResponse.json({ error: message }, { status });
  }
}
