import { NextResponse } from "next/server";
import { createProjectRecord, listProjects } from "@/lib/projects";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";

export async function GET() {
  try {
    return NextResponse.json({ projects: await listProjects() });
  } catch {
    return NextResponse.json({ error: "Could not read projects." }, { status: 503 });
  }
}

export async function POST(request) {
  const limit = checkRateLimit("projects_write", RATE_LIMITS.projects_write);
  if (!limit.ok) {
    return NextResponse.json({ error: `Too many changes. Try again in ${Math.ceil(limit.retryAfterMs / 1000)}s.` }, { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } });
  }
  try {
    const body = await request.json();
    const project = await createProjectRecord(body);
    return NextResponse.json({ project }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not create project.";
    const status = message.includes("name") || message.startsWith("Choose") ? 400 : 503;
    return NextResponse.json({ error: message }, { status });
  }
}
