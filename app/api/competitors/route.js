import { NextResponse } from "next/server";
import { aggregateDomains } from "@/lib/serp";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";
import { clientIp } from "@/lib/clientIp";
import { currentUser, unauthenticated } from "@/lib/apiAuth";

export async function GET(request) {
  const limit = checkRateLimit(`competitors_read:${clientIp(request)}`, RATE_LIMITS.competitors_read);
  if (!limit.ok) {
    return NextResponse.json({ error: `Too many aggregation requests. Try again in ${Math.ceil(limit.retryAfterMs / 1000)}s.` }, { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } });
  }
  const user = await currentUser();
  if (!user) return unauthenticated();
  try {
    const { searchParams } = new URL(request.url);
    const limit = Math.min(Math.max(Number(searchParams.get("limit")) || 50, 1), 200);
    const domains = await aggregateDomains({ limit, userId: user.id });
    return NextResponse.json({
      domains,
      notice: "Domains are aggregated from every stored SERP snapshot (live provider, imported, and user-supplied data combined).",
    });
  } catch {
    return NextResponse.json({ error: "Domain aggregation failed." }, { status: 503 });
  }
}
