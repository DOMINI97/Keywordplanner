import { NextResponse } from "next/server";
import { analyzeKeywords } from "@/lib/intelligence";
import { errorResponse } from "@/lib/http";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";
import { clientIp } from "@/lib/clientIp";
import { currentUser, unauthenticated } from "@/lib/apiAuth";

export async function POST(request) {
  const limit = checkRateLimit(`intelligence:${clientIp(request)}`, RATE_LIMITS.intelligence);
  if (!limit.ok) {
    return NextResponse.json({ error: `Too many analysis requests. Try again in ${Math.ceil(limit.retryAfterMs / 1000)}s.` }, { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } });
  }
  const user = await currentUser();
  if (!user) return unauthenticated();
  try {
    const body = await request.json();
    const result = await analyzeKeywords({
      terms: body.terms,
      country: body.country,
      language: body.language,
      weights: body.weights,
      userId: user.id,
    });
    return NextResponse.json(result);
  } catch (error) {
    const { message, status } = errorResponse(error, "Intelligence analysis failed.");
    return NextResponse.json({ error: message }, { status });
  }
}
