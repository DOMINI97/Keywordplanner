import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { buildOverview, integrationStatus } from "@/lib/overview";

export async function GET() {
  try {
    const [keywords, saved, projects, recentKeywords, jobs] = await Promise.all([
      prisma.keyword.count(),
      prisma.projectKeyword.count({ where: { saved: true } }),
      prisma.project.count(),
      prisma.keyword.findMany({ orderBy: { updatedAt: "desc" }, take: 5, select: { id: true, term: true, country: true } }),
      prisma.keywordResearchJob.findMany({ orderBy: { createdAt: "desc" }, take: 5, select: { id: true, query: true, status: true, createdAt: true } }),
    ]);
    return NextResponse.json(buildOverview({
      keywords,
      saved,
      projects,
      recentKeywords,
      activity: jobs,
      integrations: integrationStatus(),
    }));
  } catch {
    return NextResponse.json({ error: "Could not read overview from the database." }, { status: 503 });
  }
}
