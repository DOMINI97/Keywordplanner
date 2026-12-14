import { NextResponse } from "next/server";
import { listSavedKeywords, removeProjectKeywords, updateProjectKeywordMeta } from "@/lib/projects";
import { errorResponse } from "@/lib/http";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";
import { clientIp } from "@/lib/clientIp";
import { currentUser, unauthenticated } from "@/lib/apiAuth";

export async function GET() {
  const user = await currentUser();
  if (!user) return unauthenticated();
  try {
    return NextResponse.json(await listSavedKeywords({ userId: user.id }));
  } catch {
    return NextResponse.json({ error: "Could not read saved keywords." }, { status: 503 });
  }
}

// Update research notes and tags for one saved keyword in one project.
export async function PATCH(request) {
  const limit = checkRateLimit(`saved_write:${clientIp(request)}`, RATE_LIMITS.saved_write);
  if (!limit.ok) {
    return NextResponse.json({ error: `Too many changes. Try again in ${Math.ceil(limit.retryAfterMs / 1000)}s.` }, { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } });
  }
  const user = await currentUser();
  if (!user) return unauthenticated();
  try {
    const body = await request.json();
    const updated = await updateProjectKeywordMeta({
      projectId: body.projectId,
      keywordId: body.keywordId,
      notes: body.notes,
      tags: body.tags,
      userId: user.id,
    });
    return NextResponse.json({ updated });
  } catch (error) {
    const { message, status } = errorResponse(error, "Could not update the research metadata.");
    return NextResponse.json({ error: message }, { status });
  }
}

export async function DELETE(request) {
  const limit = checkRateLimit(`saved_write:${clientIp(request)}`, RATE_LIMITS.saved_write);
  if (!limit.ok) {
    return NextResponse.json({ error: `Too many changes. Try again in ${Math.ceil(limit.retryAfterMs / 1000)}s.` }, { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } });
  }
  const user = await currentUser();
  if (!user) return unauthenticated();
  try {
    const body = await request.json();
    const removed = await removeProjectKeywords(body.projectId, body.keywordIds, { userId: user.id });
    return NextResponse.json({ removed });
  } catch (error) {
    const { message, status } = errorResponse(error, "Could not remove saved keywords.");
    return NextResponse.json({ error: message }, { status });
  }
}
