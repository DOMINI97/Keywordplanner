import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { buildOverview, integrationStatus } from "@/lib/overview";
import { currentUser, unauthenticated } from "@/lib/apiAuth";

export async function GET() {
  const user = await currentUser();
  if (!user) return unauthenticated();
  try {
    const [keywords, saved, projects, recentKeywords, jobs] = await Promise.all([
      prisma.keyword.count({ where: { userId: user.id } }),
      prisma.projectKeyword.count({ where: { saved: true, project: { userId: user.id } } }),
      prisma.project.count({ where: { userId: user.id } }),
      prisma.keyword.findMany({ where: { userId: user.id }, orderBy: { updatedAt: "desc" }, take: 5, select: { id: true, term: true, country: true } }),
      prisma.keywordResearchJob.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 5, select: { id: true, query: true, status: true, createdAt: true } }),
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
