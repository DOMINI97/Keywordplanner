import { NextResponse } from "next/server";
import { listCollections, createCollection, addKeywordsToCollection, removeKeywordsFromCollection, deleteCollection } from "@/lib/database";
import { errorResponse } from "@/lib/http";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";
import { clientIp } from "@/lib/clientIp";
import { currentUser, unauthenticated } from "@/lib/apiAuth";

export async function GET() {
  const user = await currentUser();
  if (!user) return unauthenticated();
  try {
    const result = await listCollections({ userId: user.id });
    return NextResponse.json(result);
  } catch {
    return NextResponse.json({ error: "Could not list collections." }, { status: 503 });
  }
}

export async function POST(request) {
  const limit = checkRateLimit(`collections_write:${clientIp(request)}`, RATE_LIMITS.collections_write);
  if (!limit.ok) {
    return NextResponse.json({ error: `Too many collection changes. Try again in ${Math.ceil(limit.retryAfterMs / 1000)}s.` }, { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } });
  }
  const user = await currentUser();
  if (!user) return unauthenticated();
  try {
    const body = await request.json();
    const action = body.action || "create";
    if (action === "add" || action === "remove") {
      if (!body.collectionId) {
        return NextResponse.json({ error: "Choose a collection." }, { status: 400 });
      }
      const count = action === "add"
        ? await addKeywordsToCollection(body.collectionId, body.keywordIds, { userId: user.id })
        : await removeKeywordsFromCollection(body.collectionId, body.keywordIds);
      return NextResponse.json({ ok: true, action, count });
    }
    if (action === "delete") {
      const name = await deleteCollection(body.collectionId, { userId: user.id });
      return NextResponse.json({ ok: true, deleted: name });
    }
    const collection = await createCollection({ name: body.name, description: body.description, keywordIds: body.keywordIds, userId: user.id });
    return NextResponse.json({ ok: true, collection });
  } catch (error) {
    const { message, status } = errorResponse(error, "Collection request failed.");
    return NextResponse.json({ error: message }, { status });
  }
}
