import { NextResponse } from "next/server";
import { currentUser, unauthenticated } from "./apiAuth";
import { checkRateLimit, RATE_LIMITS } from "./rateLimit";
import { errorResponse } from "./http";
import { TrendsServiceError } from "./trendsService";

// Shared wrapper for every Trends API route: authenticate, rate limit, call the
// handler, and turn provider failures into honest, sanitized responses.
export function trendsRoute(handler, { bucket = "trends_lookup", fallback = "Trends lookup failed." } = {}) {
  return async function route(request) {
    const user = await currentUser();
    if (!user) return unauthenticated();

    const limit = checkRateLimit(`${bucket}:${user.id}`, RATE_LIMITS[bucket]);
    if (!limit.ok) {
      const retryAfter = Math.ceil(limit.retryAfterMs / 1000);
      return NextResponse.json(
        { error: `Too many Trends requests. Try again in ${retryAfter}s.`, kind: "rate_limited" },
        { status: 429, headers: { "Retry-After": String(retryAfter) } },
      );
    }

    try {
      const result = await handler({ request, user });
      if (result instanceof Response) return result;
      return NextResponse.json(result);
    } catch (error) {
      if (error instanceof TrendsServiceError) {
        return NextResponse.json({ error: error.message, kind: error.kind }, { status: error.status });
      }
      const { message, status } = errorResponse(error, fallback);
      return NextResponse.json({ error: message }, { status });
    }
  };
}

export async function readJsonBody(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}
