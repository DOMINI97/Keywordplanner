import { NextResponse } from "next/server";
import { collectionKeywords } from "@/lib/database";
import { errorResponse } from "@/lib/http";

export async function GET(request, { params }) {
  try {
    const { id } = await params;
    const result = await collectionKeywords(id);
    return NextResponse.json(result);
  } catch (error) {
    const { message, status } = errorResponse(error, "Collection lookup failed.");
    return NextResponse.json({ error: message }, { status });
  }
}
