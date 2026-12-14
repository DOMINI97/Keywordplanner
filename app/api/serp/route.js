import { NextResponse } from "next/server";
import { runSerpLookup } from "@/lib/serp";
import { errorResponse } from "@/lib/http";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";
import { clientIp } from "@/lib/clientIp";
import { currentUser, unauthenticated } from "@/lib/apiAuth";

export async function POST(request) {
  const limit = checkRateLimit(`serp_lookup:${clientIp(request)}`, RATE_LIMITS.serp_lookup);
  if (!limit.ok) {
    return NextResponse.json({ error: `Too many SERP lookups. Try again in ${Math.ceil(limit.retryAfterMs / 1000)}s.` }, { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } });
  }
  const user = await currentUser();
  if (!user) return unauthenticated();
  try {
    const body = await request.json();
    const term = String(body.term || "").trim();
    if (term.length < 2) {
      return NextResponse.json({ error: "Provide a keyword of at least 2 characters." }, { status: 400 });
    }
    const result = await runSerpLookup({
      term,
      country: body.country || "US",
      language: body.language || "en",
      force: Boolean(body.force),
      userId: user.id,
    });
    return NextResponse.json(result);
  } catch (error) {
    const { message, status } = errorResponse(error, "SERP lookup failed.");
    return NextResponse.json({ error: message }, { status });
  }
}
