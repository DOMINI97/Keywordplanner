import { NextResponse } from "next/server";
import { listSavedKeywords, removeProjectKeywords } from "@/lib/projects";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";

export async function GET() {
  try {
    return NextResponse.json(await listSavedKeywords());
  } catch {
    return NextResponse.json({ error: "Could not read saved keywords." }, { status: 503 });
  }
}

export async function DELETE(request) {
  const limit = checkRateLimit("saved_write", RATE_LIMITS.saved_write);
  if (!limit.ok) {
    return NextResponse.json({ error: `Too many changes. Try again in ${Math.ceil(limit.retryAfterMs / 1000)}s.` }, { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } });
  }
  try {
    const body = await request.json();
    const removed = await removeProjectKeywords(body.projectId, body.keywordIds);
    return NextResponse.json({ removed });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not remove saved keywords.";
    const status = message.startsWith("Select") || message.startsWith("None") ? 400 : 503;
    return NextResponse.json({ error: message }, { status });
  }
}
