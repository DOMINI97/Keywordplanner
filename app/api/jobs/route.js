import { NextResponse } from "next/server";
import { createJob, listJobs, JOB_TYPES } from "@/lib/jobs";
import { errorResponse } from "@/lib/http";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";
import { clientIp } from "@/lib/clientIp";
import { currentUser, unauthenticated } from "@/lib/apiAuth";

export async function GET(request) {
  const user = await currentUser();
  if (!user) return unauthenticated();
  try {
    const { searchParams } = new URL(request.url);
    const result = await listJobs({ limit: searchParams.get("limit") || 30, userId: user.id });
    return NextResponse.json(result);
  } catch {
    return NextResponse.json({ error: "Could not list jobs." }, { status: 503 });
  }
}

export async function POST(request) {
  const limit = checkRateLimit(`jobs_queue:${clientIp(request)}`, RATE_LIMITS.jobs_queue);
  if (!limit.ok) {
    return NextResponse.json({ error: `Too many queued jobs. Try again in ${Math.ceil(limit.retryAfterMs / 1000)}s.` }, { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } });
  }
  const user = await currentUser();
  if (!user) return unauthenticated();
  try {
    const body = await request.json();
    const job = await createJob({
      type: body.type,
      term: body.term,
      country: body.country || "US",
      language: body.language || "en",
      userId: user.id,
    });
    return NextResponse.json({
      ok: true,
      job,
      types: JOB_TYPES,
      notice: "Job queued. Background research jobs are processed with provider-friendly spacing.",
    });
  } catch (error) {
    const { message, status } = errorResponse(error, "Job creation failed.");
    return NextResponse.json({ error: message }, { status });
  }
}
