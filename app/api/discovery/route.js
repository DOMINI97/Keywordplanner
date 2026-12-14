import { NextResponse } from "next/server";
import { runBulkDiscovery, MAX_BULK_SEEDS } from "@/lib/discovery";
import { errorResponse } from "@/lib/http";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";
import { clientIp } from "@/lib/clientIp";

export async function POST(request) {
  const limit = checkRateLimit(`discovery:${clientIp(request)}`, RATE_LIMITS.discovery);
  if (!limit.ok) {
    return NextResponse.json({ error: `Too many discovery requests. Try again in ${Math.ceil(limit.retryAfterMs / 1000)}s.` }, { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } });
  }
  try {
    const body = await request.json();
    // The UI sends the textarea value as a string ("one seed per line");
    // parseSeeds splits it, normalizes, deduplicates and caps it. Arrays and
    // the legacy single `seed` field stay supported.
    const seeds =
      Array.isArray(body.seeds) || typeof body.seeds === "string"
        ? body.seeds
        : body.seed;
    if (Array.isArray(seeds) && seeds.length > MAX_BULK_SEEDS) {
      return NextResponse.json({ error: `Run at most ${MAX_BULK_SEEDS} seeds per discovery request.` }, { status: 400 });
    }
    const result = await runBulkDiscovery({
      seeds,
      country: body.country,
      language: body.language,
      providers: body.providers,
      modes: body.modes,
    });
    return NextResponse.json(result);
  } catch (error) {
    const { message, status } = errorResponse(error, "Discovery failed.");
    return NextResponse.json({ error: message }, { status });
  }
}
