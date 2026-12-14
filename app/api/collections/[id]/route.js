import { NextResponse } from "next/server";
import { collectionKeywords } from "@/lib/database";
import { errorResponse } from "@/lib/http";
import { currentUser, unauthenticated } from "@/lib/apiAuth";

export async function GET(request, { params }) {
  const user = await currentUser();
  if (!user) return unauthenticated();
  try {
    const { id } = await params;
    const result = await collectionKeywords(id, { userId: user.id });
    return NextResponse.json(result);
  } catch (error) {
    const { message, status } = errorResponse(error, "Collection lookup failed.");
    return NextResponse.json({ error: message }, { status });
  }
}
