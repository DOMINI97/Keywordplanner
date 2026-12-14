import { NextResponse } from "next/server";
import { aiStatus } from "@/lib/ai/ai-manager";
import { getAiPreference, saveAiPreference } from "@/lib/ai/preferences";
import { currentUser, unauthenticated } from "@/lib/apiAuth";
import { errorResponse } from "@/lib/http";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";

async function currentSettings(userId) {
  const [preference, status] = await Promise.all([
    getAiPreference(userId),
    aiStatus({ includeHealth: false }),
  ]);
  return { preference, status };
}

export async function GET() {
  const user = await currentUser();
  if (!user) return unauthenticated();
  try {
    return NextResponse.json(await currentSettings(user.id));
  } catch (error) {
    const { message, status } = errorResponse(error, "Could not load AI settings.");
    return NextResponse.json({ error: message }, { status });
  }
}

export async function PUT(request) {
  const user = await currentUser();
  if (!user) return unauthenticated();

  const limit = checkRateLimit(`ai_settings:${user.id}`, RATE_LIMITS.ai_settings);
  if (!limit.ok) {
    const seconds = Math.ceil(limit.retryAfterMs / 1000);
    return NextResponse.json(
      { error: `Too many settings changes. Try again in ${seconds}s.` },
      { status: 429, headers: { "Retry-After": String(seconds) } },
    );
  }

  try {
    const body = await request.json().catch(() => ({}));
    const preference = await saveAiPreference({ userId: user.id, input: body });
    const status = await aiStatus({ includeHealth: false });
    return NextResponse.json({ preference, status });
  } catch (error) {
    const { message, status } = errorResponse(error, "Could not save AI settings.");
    return NextResponse.json({ error: message }, { status });
  }
}
