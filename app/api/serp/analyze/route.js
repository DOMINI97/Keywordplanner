import { NextResponse } from "next/server";
import { analyzeTopPages } from "@/lib/serp";

export async function POST(request) {
  try {
    const body = await request.json();
    const term = String(body.term || "").trim();
    if (term.length < 2) {
      return NextResponse.json({ error: "Provide a keyword of at least 2 characters." }, { status: 400 });
    }
    const result = await analyzeTopPages({
      term,
      country: body.country || "US",
      language: body.language || "en",
    });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: error?.message || "Analysis failed." }, { status: 400 });
  }
}
