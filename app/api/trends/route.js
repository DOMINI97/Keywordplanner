import { NextResponse } from "next/server";
import { trendsForKeyword, refreshTrends, TRENDS_NOTICE } from "@/lib/trends";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";
import { clientIp } from "@/lib/clientIp";
import { errorResponse } from "@/lib/http";
import { currentUser, unauthenticated } from "@/lib/apiAuth";

export async function GET(request) {
  const user = await currentUser();
  if (!user) return unauthenticated();
  try {
    const { searchParams } = new URL(request.url);
    const result = await trendsForKeyword({
      term: searchParams.get("term") || "",
      country: searchParams.get("country") || "US",
      language: searchParams.get("language") || "en",
      userId: user.id,
    });
    return NextResponse.json(result);
  } catch (error) {
    const { message, status } = errorResponse(error, "Trends lookup failed.");
    return NextResponse.json({ error: message }, { status });
  }
}

export async function POST(request) {
  const limit = checkRateLimit(`trends_refresh:${clientIp(request)}`, RATE_LIMITS.trends_refresh);
  if (!limit.ok) {
    return NextResponse.json({ error: `Too many refresh requests. Try again in ${Math.ceil(limit.retryAfterMs / 1000)}s.` }, { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } });
  }
  const user = await currentUser();
  if (!user) return unauthenticated();
  try {
    const body = await request.json();
    const result = await refreshTrends({
      term: body.term,
      country: body.country || "US",
      language: body.language || "en",
      userId: user.id,
    });
    return NextResponse.json({ ...result, defaultNotice: TRENDS_NOTICE });
  } catch (error) {
    const { message, status } = errorResponse(error, "Trends refresh failed.");
    return NextResponse.json({ error: message }, { status });
  }
}
