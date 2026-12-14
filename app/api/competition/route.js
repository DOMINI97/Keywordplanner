import { NextResponse } from "next/server";
import { analyzeCompetitionKeywords } from "@/lib/competition";
import { errorResponse } from "@/lib/http";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";
import { clientIp } from "@/lib/clientIp";
import { currentUser } from "@/lib/apiAuth";
import { guestIpHash } from "@/lib/guest";

export async function POST(request) {
  const limit = checkRateLimit(`competition_analyze:${clientIp(request)}`, RATE_LIMITS.competition_analyze);
  if (!limit.ok) {
    return NextResponse.json(
      { error: `Too many competition analyses. Try again in ${Math.ceil(limit.retryAfterMs / 1000)}s.` },
      { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } },
    );
  }
  const user = await currentUser();
  const guestHash = user ? null : guestIpHash(request);
  try {
    const body = await request.json();
    const result = await analyzeCompetitionKeywords({
      terms: body.terms,
      country: body.country || "US",
      language: body.language || "en",
      userId: user?.id,
      guestIpHash: guestHash,
      forceSerp: Boolean(body.forceSerp),
      refreshAds: body.refreshAds !== false,
    });
    return NextResponse.json(result);
  } catch (error) {
    const { message, status } = errorResponse(error, "Competition analysis failed.");
    return NextResponse.json({ error: message }, { status });
  }
}
