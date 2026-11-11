import { NextResponse } from "next/server";
import { runQueuedJobs } from "@/lib/jobs";

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const result = await runQueuedJobs({ limit: body.limit });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: error?.message || "Job processing failed." }, { status: 503 });
  }
}
