import { NextResponse } from "next/server";
import { getSerpHistory } from "@/lib/serp";
import { errorResponse } from "@/lib/http";
import { currentUser, unauthenticated } from "@/lib/apiAuth";

export async function GET(request) {
  const user = await currentUser();
  if (!user) return unauthenticated();
  try {
    const { searchParams } = new URL(request.url);
    const term = searchParams.get("term") || "";
    const country = searchParams.get("country") || "US";
    const language = searchParams.get("language") || "en";
    const history = await getSerpHistory({ term, country, language, userId: user.id });
    return NextResponse.json(history);
  } catch (error) {
    const { message, status } = errorResponse(error, "History lookup failed.");
    return NextResponse.json({ error: message }, { status });
  }
}
