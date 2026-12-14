import { NextResponse } from "next/server";
import { analyzeTopPages } from "@/lib/serp";
import { errorResponse } from "@/lib/http";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";
import { clientIp } from "@/lib/clientIp";
import { currentUser, unauthenticated } from "@/lib/apiAuth";

export async function POST(request) {
  const limit = checkRateLimit(`serp_analyze:${clientIp(request)}`, RATE_LIMITS.serp_analyze);
  if (!limit.ok) {
    return NextResponse.json({ error: `Too many analysis requests. Try again in ${Math.ceil(limit.retryAfterMs / 1000)}s.` }, { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } });
  }
  const user = await currentUser();
  if (!user) return unauthenticated();
  try {
    const body = await request.json();
    const term = String(body.term || "").trim();
    if (term.length < 2) {
      return NextResponse.json({ error: "Provide a keyword of at least 2 characters." }, { status: 400 });
    }
    const result = await analyzeTopPages({
      term,
      country: body.country || "US",
      language: body.language || "en",
      userId: user.id,
    });
    return NextResponse.json(result);
  } catch (error) {
    const { message, status } = errorResponse(error, "Analysis failed.");
    return NextResponse.json({ error: message }, { status });
  }
}
