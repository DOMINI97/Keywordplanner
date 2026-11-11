import { NextResponse } from "next/server";
import { listCollections, createCollection, addKeywordsToCollection, removeKeywordsFromCollection, deleteCollection } from "@/lib/database";
import { errorResponse } from "@/lib/http";

export async function GET() {
  try {
    const result = await listCollections();
    return NextResponse.json(result);
  } catch {
    return NextResponse.json({ error: "Could not list collections." }, { status: 503 });
  }
}

export async function POST(request) {
  try {
    const body = await request.json();
    const action = body.action || "create";
    if (action === "add" || action === "remove") {
      if (!body.collectionId) {
        return NextResponse.json({ error: "Choose a collection." }, { status: 400 });
      }
      const count = action === "add"
        ? await addKeywordsToCollection(body.collectionId, body.keywordIds)
        : await removeKeywordsFromCollection(body.collectionId, body.keywordIds);
      return NextResponse.json({ ok: true, action, count });
    }
    if (action === "delete") {
      const name = await deleteCollection(body.collectionId);
      return NextResponse.json({ ok: true, deleted: name });
    }
    const collection = await createCollection({ name: body.name, description: body.description, keywordIds: body.keywordIds });
    return NextResponse.json({ ok: true, collection });
  } catch (error) {
    const { message, status } = errorResponse(error, "Collection request failed.");
    return NextResponse.json({ error: message }, { status });
  }
}
