import { NextResponse } from "next/server";
import { runQueuedJobs } from "@/lib/jobs";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";

export async function POST(request) {
  const limit = checkRateLimit("jobs_run", RATE_LIMITS.jobs_run);
  if (!limit.ok) {
    return NextResponse.json({ error: `Job processing is rate limited. Try again in ${Math.ceil(limit.retryAfterMs / 1000)}s.` }, { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } });
  }
  try {
    const body = await request.json().catch(() => ({}));
    const result = await runQueuedJobs({ limit: body.limit });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: error?.message || "Job processing failed." }, { status: 503 });
  }
}
