import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { createKeywordRecord } from "@/lib/keywords";
import { isKnownMarket } from "@/lib/markets";
import { isKnownLanguage } from "@/lib/languages";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";

const MAX_BULK_SAVE = 100;

export async function POST(request) {
  const limit = checkRateLimit("bulk_save", RATE_LIMITS.bulk_save);
  if (!limit.ok) {
    return NextResponse.json({ error: `Too many bulk saves. Try again in ${Math.ceil(limit.retryAfterMs / 1000)}s.` }, { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } });
  }
  try {
    const body = await request.json();
    const terms = Array.isArray(body.terms) ? body.terms : [];
    if (terms.length === 0) {
      return NextResponse.json({ error: "Select at least one keyword to save." }, { status: 400 });
    }
    if (terms.length > MAX_BULK_SAVE) {
      return NextResponse.json({ error: `Save at most ${MAX_BULK_SAVE} keywords at a time.` }, { status: 400 });
    }
    if (!isKnownMarket(body.country)) {
      return NextResponse.json({ error: "Choose a supported market." }, { status: 400 });
    }
    if (!isKnownLanguage(body.language)) {
      return NextResponse.json({ error: "Choose a supported language." }, { status: 400 });
    }
    if (body.projectId) {
      const project = await prisma.project.findUnique({ where: { id: body.projectId }, select: { id: true } });
      if (!project) {
        return NextResponse.json({ error: "Project not found." }, { status: 400 });
      }
    }

    let saved = 0;
    let skipped = 0;
    const errors = [];
    for (const term of terms.slice(0, MAX_BULK_SAVE)) {
      try {
        await createKeywordRecord({
          term,
          country: body.country,
          language: body.language,
          projectId: body.projectId || undefined,
        });
        saved += 1;
      } catch (error) {
        skipped += 1;
        if (errors.length < 3) errors.push(error instanceof Error ? error.message : "unknown error");
      }
    }
    return NextResponse.json({ saved, skipped, errors });
  } catch {
    return NextResponse.json({ error: "Could not save keywords." }, { status: 503 });
  }
}
