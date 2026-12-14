import { NextResponse } from "next/server";
import { aiStatus } from "@/lib/ai/ai-manager";
import { getAiPreference } from "@/lib/ai/preferences";
import { currentUser, unauthenticated } from "@/lib/apiAuth";
import { errorResponse } from "@/lib/http";

export async function GET(request) {
  const user = await currentUser();
  if (!user) return unauthenticated();
  try {
    const { searchParams } = new URL(request.url);
    const includeHealth = searchParams.get("health") !== "0";
    const [status, preference] = await Promise.all([
      aiStatus({ includeHealth }),
      getAiPreference(user.id),
    ]);
    return NextResponse.json({ ...status, preference });
  } catch (error) {
    const { message, status } = errorResponse(error, "Could not load AI provider status.");
    return NextResponse.json({ error: message }, { status });
  }
}
