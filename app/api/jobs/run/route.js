import { NextResponse } from "next/server";
import { runQueuedJobs } from "@/lib/jobs";
import { errorResponse } from "@/lib/http";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";
import { clientIp } from "@/lib/clientIp";
import { currentUser, unauthenticated } from "@/lib/apiAuth";

export async function POST(request) {
  const limit = checkRateLimit(`jobs_run:${clientIp(request)}`, RATE_LIMITS.jobs_run);
  if (!limit.ok) {
    return NextResponse.json({ error: `Job processing is rate limited. Try again in ${Math.ceil(limit.retryAfterMs / 1000)}s.` }, { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } });
  }
  const user = await currentUser();
  if (!user) return unauthenticated();
  try {
    const body = await request.json().catch(() => ({}));
    const result = await runQueuedJobs({ limit: body.limit, userId: user.id });
    return NextResponse.json(result);
  } catch (error) {
    const { message, status } = errorResponse(error, "Job processing failed.");
    return NextResponse.json({ error: message }, { status });
  }
}
