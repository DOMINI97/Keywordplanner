import { NextResponse } from "next/server";
import { fetchTermMetrics } from "@/lib/metrics";
import { errorResponse } from "@/lib/http";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";
import { currentUser } from "@/lib/apiAuth";
import { guestIpHash } from "@/lib/guest";

export async function POST(request) {
  const user = await currentUser();
  const guestHash = user ? null : guestIpHash(request);
  const limit = checkRateLimit(`metrics_fetch:${user?.id || guestHash}`, RATE_LIMITS.metrics_fetch);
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
      userId: user?.id,
      guestIpHash: guestHash,
      // Accounts may fetch metrics for any term; guests only for keywords they
      // have already saved, so this endpoint can never create extra guest rows.
      createMissing: Boolean(user),
    });
    return NextResponse.json(result);
  } catch (error) {
    const { message, status } = errorResponse(error, "Could not fetch metrics.");
    return NextResponse.json({ error: message }, { status });
  }
}
