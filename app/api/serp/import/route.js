import { NextResponse } from "next/server";
import { importSerp, parseUserSerpInput, MAX_IMPORT_ROWS } from "@/lib/serp";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";

export async function POST(request) {
  const limit = checkRateLimit("serp_import", RATE_LIMITS.serp_import);
  if (!limit.ok) {
    return NextResponse.json({ error: `Too many imports. Try again in ${Math.ceil(limit.retryAfterMs / 1000)}s.` }, { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } });
  }
  try {
    const body = await request.json();
    const term = String(body.term || "").trim();
    if (term.length < 2) {
      return NextResponse.json({ error: "Provide a keyword of at least 2 characters." }, { status: 400 });
    }
    if (typeof body.text !== "string" && !Array.isArray(body.rows)) {
      return NextResponse.json({ error: "Paste ranking URLs (one per line) or provide rows." }, { status: 400 });
    }
    if (typeof body.text === "string") {
      const preview = parseUserSerpInput(body.text);
      if (preview.rows.length > MAX_IMPORT_ROWS) {
        return NextResponse.json({ error: `Import at most ${MAX_IMPORT_ROWS} rows per snapshot.` }, { status: 400 });
      }
    }
    const result = await importSerp({
      term,
      country: body.country || "US",
      language: body.language || "en",
      text: body.text,
      rows: body.rows,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return NextResponse.json({ error: error?.message || "Import failed." }, { status: 400 });
  }
}
