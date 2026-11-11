import { NextResponse } from "next/server";
import { trendsForKeyword, refreshTrends, TRENDS_NOTICE } from "@/lib/trends";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";
import { errorResponse } from "@/lib/http";

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const result = await trendsForKeyword({
      term: searchParams.get("term") || "",
      country: searchParams.get("country") || "US",
      language: searchParams.get("language") || "en",
    });
    return NextResponse.json(result);
  } catch (error) {
    const { message, status } = errorResponse(error, "Trends lookup failed.");
    return NextResponse.json({ error: message }, { status });
  }
}

export async function POST(request) {
  const limit = checkRateLimit("trends_refresh", RATE_LIMITS.trends_refresh);
  if (!limit.ok) {
    return NextResponse.json({ error: `Too many refresh requests. Try again in ${Math.ceil(limit.retryAfterMs / 1000)}s.` }, { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } });
  }
  try {
    const body = await request.json();
    const result = await refreshTrends({
      term: body.term,
      country: body.country || "US",
      language: body.language || "en",
    });
    return NextResponse.json({ ...result, defaultNotice: TRENDS_NOTICE });
  } catch (error) {
    return NextResponse.json({ error: error?.message || "Trends refresh failed." }, { status: 400 });
  }
}
