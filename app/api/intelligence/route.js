import { NextResponse } from "next/server";
import { analyzeKeywords } from "@/lib/intelligence";

export async function POST(request) {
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
