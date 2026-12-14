import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { clusterKeywords } from "@/lib/intelligence/clustering";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";
import { clientIp } from "@/lib/clientIp";
import { currentUser, unauthenticated } from "@/lib/apiAuth";

export async function POST(request) {
  const limit = checkRateLimit(`intelligence:${clientIp(request)}`, RATE_LIMITS.intelligence);
  if (!limit.ok) {
    return NextResponse.json({ error: `Too many clustering requests. Try again in ${Math.ceil(limit.retryAfterMs / 1000)}s.` }, { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } });
  }
  const user = await currentUser();
  if (!user) return unauthenticated();
  try {
    const body = await request.json();
    const mode = ["exact", "phrase", "topic", "intent"].includes(body.mode) ? body.mode : "phrase";

    let terms = Array.isArray(body.terms) ? body.terms : null;
    if (!terms) {
      const keywords = await prisma.keyword.findMany({
        where: { userId: user.id },
        orderBy: { updatedAt: "desc" },
        take: 500,
        select: { term: true },
      });
      terms = keywords.map((keyword) => keyword.term);
    }
    if (terms.length === 0) {
      return NextResponse.json({ mode, groups: [], notice: "No keywords stored yet. Save or discover keywords first." });
    }

    const groups = clusterKeywords(terms, mode);
    return NextResponse.json({
      mode,
      groups,
      notice: "Clusters are computed locally from your stored keywords. Phrase and topic grouping use token similarity, not external embeddings.",
    });
  } catch {
    return NextResponse.json({ error: "Clustering failed." }, { status: 503 });
  }
}
