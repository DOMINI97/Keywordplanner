import { NextResponse } from "next/server";
import { runDiscovery } from "@/lib/discovery";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";

export async function POST(request) {
  const limit = checkRateLimit("discovery", RATE_LIMITS.discovery);
  if (!limit.ok) {
    return NextResponse.json({ error: `Too many discovery requests. Try again in ${Math.ceil(limit.retryAfterMs / 1000)}s.` }, { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } });
  }
  try {
    const body = await request.json();
    const result = await runDiscovery({
      seed: body.seed,
      country: body.country,
      language: body.language,
      providers: body.providers,
      modes: body.modes,
    });
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Discovery failed.";
    const status = message.startsWith("Enter") || message.startsWith("Choose") ? 400 : 503;
    return NextResponse.json({ error: message }, { status });
  }
}
