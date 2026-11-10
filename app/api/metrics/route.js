import { NextResponse } from "next/server";
import { fetchTermMetrics } from "@/lib/metrics";

export async function POST(request) {
  try {
    const body = await request.json();
    const result = await fetchTermMetrics({
      terms: body.terms,
      country: body.country,
      language: body.language,
      providers: body.providers,
    });
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not fetch metrics.";
    const status = message.startsWith("Provide") || message.startsWith("Choose") || message.startsWith("Fetch") ? 400 : 503;
    return NextResponse.json({ error: message }, { status });
  }
}
