import { NextResponse } from "next/server";
import { listKeywordDatabase, compareCountries } from "@/lib/database";

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    if (searchParams.get("compare")) {
      const result = await compareCountries({ term: searchParams.get("compare") });
      return NextResponse.json(result);
    }
    const result = await listKeywordDatabase({
      query: searchParams.get("query") || "",
      country: searchParams.get("country") || "",
      language: searchParams.get("language") || "",
      limit: searchParams.get("limit") || 50,
      offset: searchParams.get("offset") || 0,
    });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: error?.message || "Database query failed." }, { status: 400 });
  }
}
