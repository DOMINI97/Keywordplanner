import { NextResponse } from "next/server";
import { createProjectRecord, listProjects } from "@/lib/projects";
import { errorResponse } from "@/lib/http";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";
import { clientIp } from "@/lib/clientIp";
import { currentUser, unauthenticated } from "@/lib/apiAuth";

export async function GET() {
  const user = await currentUser();
  if (!user) return unauthenticated();
  try {
    return NextResponse.json({ projects: await listProjects({ userId: user.id }) });
  } catch {
    return NextResponse.json({ error: "Could not read projects." }, { status: 503 });
  }
}

export async function POST(request) {
  const limit = checkRateLimit(`projects_write:${clientIp(request)}`, RATE_LIMITS.projects_write);
  if (!limit.ok) {
    return NextResponse.json({ error: `Too many changes. Try again in ${Math.ceil(limit.retryAfterMs / 1000)}s.` }, { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } });
  }
  const user = await currentUser();
  if (!user) return unauthenticated();
  try {
    const body = await request.json();
    const project = await createProjectRecord({ ...body, userId: user.id });
    return NextResponse.json({ project }, { status: 201 });
  } catch (error) {
    const { message, status } = errorResponse(error, "Could not create project.");
    return NextResponse.json({ error: message }, { status });
  }
}
