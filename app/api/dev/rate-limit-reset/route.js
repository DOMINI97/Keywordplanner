import { NextResponse } from "next/server";
import { resetRateLimits } from "@/lib/rateLimit";

// Dev-only helper: clears in-memory rate-limit windows so test runs do not
// wait for them to expire. Disabled in production builds.
export async function POST() {
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "Not available." }, { status: 404 });
  }
  resetRateLimits();
  return NextResponse.json({ ok: true });
}
