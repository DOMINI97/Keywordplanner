import { prisma } from "./db";
import { isKnownMarket } from "./markets";

export async function listProjects() {
  return prisma.project.findMany({
    orderBy: { updatedAt: "desc" },
    include: { _count: { select: { keywords: true } } },
  });
}

export async function createProjectRecord({ name, description, market = "US" }) {
  const clean = String(name || "").trim();
  if (clean.length < 2 || clean.length > 80) {
    throw new Error("Project name must be between 2 and 80 characters.");
  }
  if (!isKnownMarket(market)) {
    throw new Error("Choose a supported market.");
  }
  return prisma.project.create({
    data: {
      name: clean,
      description: description ? String(description).slice(0, 500) : null,
      market,
    },
  });
}
