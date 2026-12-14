import { NextResponse } from "next/server";
import {
  getResearchRun,
  listResearchRuns,
  runResearch,
} from "@/lib/keyword-research/orchestrator";
import { currentUser, unauthenticated } from "@/lib/apiAuth";
import { errorResponse } from "@/lib/http";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";

// Collapse concurrent identical requests from the same user into one run.
// Completed results are separately cached by lib/keyword-research/orchestrator.
const inFlight = new Map();

export async function POST(request) {
  const user = await currentUser();
  if (!user) return unauthenticated();

  const limit = checkRateLimit(`research:${user.id}`, RATE_LIMITS.research);
  if (!limit.ok) {
    const seconds = Math.ceil(limit.retryAfterMs / 1000);
    return NextResponse.json(
      { error: `Too many research runs. Try again in ${seconds}s.` },
      { status: 429, headers: { "Retry-After": String(seconds) } },
    );
  }

  try {
    const body = await request.json().catch(() => ({}));
    // Whitelist request fields. Internal dependency injection is for tests
    // only and must never be reachable from an HTTP body (it can carry
    // server environment overrides such as the AI endpoint).
    const input = {
      term: body.term,
      country: body.country,
      language: body.language,
      mode: body.mode,
      aiMode: body.aiMode,
      aiProvider: body.aiProvider,
      fallback: typeof body.fallback === "boolean" ? body.fallback : undefined,
      force: body.force === true,
      maxKeywords: body.maxKeywords,
      googleAdsTerms: body.googleAdsTerms,
      userId: user.id,
    };
    const dedupeKey = `${user.id}:${JSON.stringify(input)}`;
    if (!input.force && inFlight.has(dedupeKey)) {
      const shared = await inFlight.get(dedupeKey);
      return NextResponse.json({ ...shared, deduplicated: true });
    }
    const run = runResearch(input);
    inFlight.set(dedupeKey, run);
    let result;
    try {
      result = await run;
    } finally {
      inFlight.delete(dedupeKey);
    }
    return NextResponse.json(result);
  } catch (error) {
    const { message, status } = errorResponse(error, "Hybrid research failed.");
    return NextResponse.json({ error: message }, { status });
  }
}

export async function GET(request) {
  const user = await currentUser();
  if (!user) return unauthenticated();
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    if (id) {
      const result = await getResearchRun({ id, userId: user.id });
      return NextResponse.json(result);
    }
    const result = await listResearchRuns({
      userId: user.id,
      limit: searchParams.get("limit") || 20,
      offset: searchParams.get("offset") || 0,
    });
    return NextResponse.json(result);
  } catch (error) {
    const { message, status } = errorResponse(error, "Could not load research history.");
    return NextResponse.json({ error: message }, { status });
  }
}
