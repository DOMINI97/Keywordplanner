import { NextResponse } from "next/server";
import { createJob, listJobs, JOB_TYPES } from "@/lib/jobs";
import { errorResponse } from "@/lib/http";

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const result = await listJobs({ limit: searchParams.get("limit") || 30 });
    return NextResponse.json(result);
  } catch {
    return NextResponse.json({ error: "Could not list jobs." }, { status: 503 });
  }
}

export async function POST(request) {
  try {
    const body = await request.json();
    const job = await createJob({
      type: body.type,
      term: body.term,
      country: body.country || "US",
      language: body.language || "en",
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
