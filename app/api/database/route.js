import { NextResponse } from "next/server";
import { listKeywordDatabase, compareCountries } from "@/lib/database";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";
import { clientIp } from "@/lib/clientIp";
import { errorResponse } from "@/lib/http";
import { currentUser, unauthenticated } from "@/lib/apiAuth";

export async function GET(request) {
  const limit = checkRateLimit(`database_search:${clientIp(request)}`, RATE_LIMITS.database_search);
  if (!limit.ok) {
    return NextResponse.json({ error: `Too many database queries. Try again in ${Math.ceil(limit.retryAfterMs / 1000)}s.` }, { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } });
  }
  const user = await currentUser();
  if (!user) return unauthenticated();
  try {
    const { searchParams } = new URL(request.url);
    if (searchParams.get("compare")) {
      const result = await compareCountries({ term: searchParams.get("compare"), userId: user.id });
      return NextResponse.json(result);
    }
    const result = await listKeywordDatabase({
      query: searchParams.get("query") || "",
      country: searchParams.get("country") || "",
      language: searchParams.get("language") || "",
      limit: searchParams.get("limit") || 50,
      offset: searchParams.get("offset") || 0,
      userId: user.id,
    });
    return NextResponse.json(result);
  } catch (error) {
    const { message, status } = errorResponse(error, "Database query failed.");
    return NextResponse.json({ error: message }, { status });
  }
}
