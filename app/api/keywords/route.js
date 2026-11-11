import { NextResponse } from "next/server";
import { createKeywordRecord, listKeywords } from "@/lib/keywords";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const keywords = await listKeywords({
      query: searchParams.get("query") || "",
      country: searchParams.get("country") || "",
      language: searchParams.get("language") || "",
      limit: searchParams.get("limit") || 100,
      offset: searchParams.get("offset") || 0,
    });
    return NextResponse.json({ keywords });
  } catch {
    return NextResponse.json({ error: "Could not read keywords." }, { status: 503 });
  }
}

export async function POST(request) {
  const limit = checkRateLimit("keywords_write", RATE_LIMITS.keywords_write);
  if (!limit.ok) {
    return NextResponse.json({ error: `Too many saves. Try again in ${Math.ceil(limit.retryAfterMs / 1000)}s.` }, { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } });
  }
  try {
    const body = await request.json();
    const keyword = await createKeywordRecord(body);
    return NextResponse.json({ keyword, volume: null, volumeLabel: "Not available" }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not save keyword.";
    const status = message.startsWith("Enter") || message.startsWith("Choose") ? 400 : 503;
    return NextResponse.json({ error: message }, { status });
  }
}
