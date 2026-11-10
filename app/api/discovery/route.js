import { NextResponse } from "next/server";
import { runDiscovery } from "@/lib/discovery";

export async function POST(request) {
  try {
    const body = await request.json();
    const result = await runDiscovery({
      seed: body.seed,
      country: body.country,
      language: body.language,
      providers: body.providers,
      modes: body.modes,
    });
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Discovery failed.";
    const status = message.startsWith("Enter") || message.startsWith("Choose") ? 400 : 503;
    return NextResponse.json({ error: message }, { status });
  }
}
