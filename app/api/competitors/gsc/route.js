import { NextResponse } from "next/server";
import { gscKeywordDiscovery, gscPositionHistory } from "@/lib/serp";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";

export async function POST(request) {
  const limit = checkRateLimit("gsc", RATE_LIMITS.gsc);
  if (!limit.ok) {
    return NextResponse.json({ error: `Too many Search Console requests. Try again in ${Math.ceil(limit.retryAfterMs / 1000)}s.` }, { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } });
  }
  try {
    const body = await request.json();
    const action = body.action === "positions" ? "positions" : "discover";

    if (action === "discover") {
      const result = await gscKeywordDiscovery({ rowLimit: Math.min(Number(body.rowLimit) || 50, 200) });
      return NextResponse.json(result);
    }

    const term = String(body.term || "").trim();
    if (term.length < 2) {
      return NextResponse.json({ error: "Provide a keyword of at least 2 characters." }, { status: 400 });
    }
    const result = await gscPositionHistory({
      term,
      country: body.country || "US",
      language: body.language || "en",
    });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: error?.message || "Search Console request failed." }, { status: 400 });
  }
}
