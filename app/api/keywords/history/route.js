import { NextResponse } from "next/server";
import { clearKeywordHistory, clearAllHistory } from "@/lib/keywords";
import { errorResponse } from "@/lib/http";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";
import { clientIp } from "@/lib/clientIp";
import { currentUser, unauthenticated } from "@/lib/apiAuth";

// Clears the signed-in account's research history (SERP snapshots, metrics,
// trend points, and matching research jobs). Keywords stay saved unless the
// caller also deletes them via DELETE /api/keywords.
export async function DELETE(request) {
  const limit = checkRateLimit(`keywords_delete:${clientIp(request)}`, RATE_LIMITS.keywords_delete);
  if (!limit.ok) {
    return NextResponse.json({ error: `Too many deletions. Try again in ${Math.ceil(limit.retryAfterMs / 1000)}s.` }, { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } });
  }
  const user = await currentUser();
  if (!user) return unauthenticated();
  try {
    const body = await request.json().catch(() => ({}));
    const result = body.all
      ? await clearAllHistory({ userId: user.id })
      : await clearKeywordHistory({
          keywordId: body.keywordId || undefined,
          term: body.term,
          country: body.country || "US",
          language: body.language || "en",
          userId: user.id,
        });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    const { message, status } = errorResponse(error, "Could not clear the history.");
    return NextResponse.json({ error: message }, { status });
  }
}
