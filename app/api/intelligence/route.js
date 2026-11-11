import { NextResponse } from "next/server";
import { analyzeKeywords } from "@/lib/intelligence";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";

export async function POST(request) {
  const limit = checkRateLimit("intelligence", RATE_LIMITS.intelligence);
  if (!limit.ok) {
    return NextResponse.json({ error: `Too many analysis requests. Try again in ${Math.ceil(limit.retryAfterMs / 1000)}s.` }, { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } });
  }
  try {
    const body = await request.json();
    const result = await analyzeKeywords({
      terms: body.terms,
      country: body.country,
      language: body.language,
      weights: body.weights,
    });
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Intelligence analysis failed.";
    const status = message.startsWith("Provide") || message.startsWith("Choose") || message.startsWith("Fetch") ? 400 : 503;
    return NextResponse.json({ error: message }, { status });
  }
}
