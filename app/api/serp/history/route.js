import { NextResponse } from "next/server";
import { getSerpHistory } from "@/lib/serp";
import { errorResponse } from "@/lib/http";

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const term = searchParams.get("term") || "";
    const country = searchParams.get("country") || "US";
    const language = searchParams.get("language") || "en";
    const history = await getSerpHistory({ term, country, language });
    return NextResponse.json(history);
  } catch (error) {
    const { message, status } = errorResponse(error, "History lookup failed.");
    return NextResponse.json({ error: message }, { status });
  }
}
