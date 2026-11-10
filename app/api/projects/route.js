import { NextResponse } from "next/server";
import { createProjectRecord, listProjects } from "@/lib/projects";

export async function GET() {
  try {
    return NextResponse.json({ projects: await listProjects() });
  } catch {
    return NextResponse.json({ error: "Could not read projects." }, { status: 503 });
  }
}

export async function POST(request) {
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
