import { NextResponse } from "next/server";
import { collectionKeywords } from "@/lib/database";

export async function GET(request, { params }) {
  try {
    const { id } = await params;
    const result = await collectionKeywords(id);
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: error?.message || "Collection lookup failed." }, { status: 400 });
  }
}
