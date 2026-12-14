import { NextResponse } from "next/server";
import { countKeywords, createKeywordRecord, deleteKeywords, deleteAllKeywords, listKeywords } from "@/lib/keywords";
import { currentUser } from "@/lib/apiAuth";
import { errorResponse } from "@/lib/http";
import { normalizePagination } from "@/lib/pagination";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";
import { scheduleMetricsRefresh } from "@/lib/metricsAuto";
import { scheduleCompetitionRefresh } from "@/lib/competitionAuto";
import { guestIpHash, guestUsage } from "@/lib/guest";

export async function GET(request) {
  const user = await currentUser();
  const guestHash = user ? null : guestIpHash(request);
  try {
    const { searchParams } = new URL(request.url);
    const filters = {
      query: searchParams.get("query") || "",
      country: searchParams.get("country") || "",
      language: searchParams.get("language") || "",
    };
    const { limit, offset } = normalizePagination({
      limit: searchParams.get("limit") || 100,
      offset: searchParams.get("offset") || 0,
      defaultLimit: 100,
    });
    const [keywords, total, guest] = await Promise.all([
      listKeywords({ ...filters, limit, offset, userId: user?.id, guestIpHash: guestHash }),
      countKeywords({ ...filters, userId: user?.id, guestIpHash: guestHash }),
      guestHash ? guestUsage(guestHash) : Promise.resolve(null),
    ]);
    return NextResponse.json({ keywords, total, limit, offset, guest });
  } catch {
    return NextResponse.json({ error: "Could not read keywords." }, { status: 503 });
  }
}

export async function POST(request) {
  const user = await currentUser();
  const guestHash = user ? null : guestIpHash(request);
  const limit = checkRateLimit(`keywords_write:${user?.id || guestHash}`, RATE_LIMITS.keywords_write);
  if (!limit.ok) {
    return NextResponse.json({ error: `Too many saves. Try again in ${Math.ceil(limit.retryAfterMs / 1000)}s.` }, { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } });
  }
  try {
    const body = await request.json();
    const keyword = await createKeywordRecord({ ...body, userId: user?.id, guestIpHash: guestHash });
    const metricsScheduled = scheduleMetricsRefresh({
      terms: [keyword.term],
      country: keyword.country,
      language: keyword.language,
      userId: user?.id,
      guestIpHash: guestHash,
    });
    const competitionScheduled = scheduleCompetitionRefresh({
      terms: [keyword.term],
      country: keyword.country,
      language: keyword.language,
      userId: user?.id,
      guestIpHash: guestHash,
    });
    const guest = guestHash ? await guestUsage(guestHash) : null;
    return NextResponse.json(
      { keyword, volume: null, volumeLabel: "Not available", metricsScheduled, competitionScheduled, guest },
      { status: 201 },
    );
  } catch (error) {
    if (error?.code === "guest_limit_reached") {
      return NextResponse.json(
        { error: error.message, code: error.code, guest: error.guest },
        { status: 403 },
      );
    }
    const { message, status } = errorResponse(error, "Could not save keyword.");
    return NextResponse.json({ error: message }, { status });
  }
}

export async function DELETE(request) {
  const user = await currentUser();
  const guestHash = user ? null : guestIpHash(request);
  const limit = checkRateLimit(`keywords_delete:${user?.id || guestHash}`, RATE_LIMITS.keywords_delete);
  if (!limit.ok) {
    return NextResponse.json({ error: `Too many deletions. Try again in ${Math.ceil(limit.retryAfterMs / 1000)}s.` }, { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } });
  }
  try {
    const body = await request.json();
    // Guests may remove individual keywords, but "delete all" would reset the
    // free-trial counter and let them keep saving forever. Require an account.
    if (body.all && !user) {
      return NextResponse.json(
        { error: "Create a free account to clear all saved keywords.", code: "guest_all_delete_blocked" },
        { status: 403 },
      );
    }
    const removed = body.all
      ? await deleteAllKeywords({ userId: user?.id, guestIpHash: guestHash })
      : await deleteKeywords(body.ids, { userId: user?.id, guestIpHash: guestHash });
    const guest = guestHash ? await guestUsage(guestHash) : null;
    return NextResponse.json({ removed, guest });
  } catch (error) {
    const { message, status } = errorResponse(error, "Could not remove keywords.");
    return NextResponse.json({ error: message }, { status });
  }
}
