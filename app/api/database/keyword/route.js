import { NextResponse } from "next/server";
import { keywordDetail } from "@/lib/database";

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const term = searchParams.get("term") || "";
    const country = searchParams.get("country") || "US";
    const language = searchParams.get("language") || "en";
    const result = await keywordDetail({ term, country, language });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: error?.message || "Detail lookup failed." }, { status: 400 });
  }
}
