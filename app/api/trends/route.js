import { NextResponse } from "next/server";
import { trendsForKeyword, refreshTrends, TRENDS_NOTICE } from "@/lib/trends";

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const result = await trendsForKeyword({
      term: searchParams.get("term") || "",
      country: searchParams.get("country") || "US",
      language: searchParams.get("language") || "en",
    });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: error?.message || "Trends lookup failed." }, { status: 400 });
  }
}

export async function POST(request) {
  try {
    const body = await request.json();
    const result = await refreshTrends({
      term: body.term,
      country: body.country || "US",
      language: body.language || "en",
    });
    return NextResponse.json({ ...result, defaultNotice: TRENDS_NOTICE });
  } catch (error) {
    return NextResponse.json({ error: error?.message || "Trends refresh failed." }, { status: 400 });
  }
}
