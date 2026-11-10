import { NextResponse } from "next/server";
import { createKeywordRecord, listKeywords } from "@/lib/keywords";

export async function GET() {
  try {
    const keywords = await listKeywords();
    return NextResponse.json({ keywords });
  } catch {
    return NextResponse.json({ error: "Could not read keywords." }, { status: 503 });
  }
}

export async function POST(request) {
  try {
    const body = await request.json();
    const keyword = await createKeywordRecord(body);
    return NextResponse.json({ keyword, volume: null, volumeLabel: "Not available" }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not save keyword.";
    const status = message.startsWith("Enter") || message.startsWith("Choose") ? 400 : 503;
    return NextResponse.json({ error: message }, { status });
  }
}
