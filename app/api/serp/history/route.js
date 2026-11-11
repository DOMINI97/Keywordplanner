import { NextResponse } from "next/server";
import { getSerpHistory } from "@/lib/serp";

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const term = searchParams.get("term") || "";
    const country = searchParams.get("country") || "US";
    const language = searchParams.get("language") || "en";
    const history = await getSerpHistory({ term, country, language });
    return NextResponse.json(history);
  } catch (error) {
    return NextResponse.json({ error: error?.message || "History lookup failed." }, { status: 400 });
  }
}
