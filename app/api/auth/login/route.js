import { NextResponse } from "next/server";
import { authenticateUser, establishSession } from "@/lib/auth";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";
import { clientIp } from "@/lib/clientIp";
import { claimGuestKeywords, guestIpHash } from "@/lib/guest";

export async function POST(request) {
  const limit = checkRateLimit(`auth_login:${clientIp(request)}`, RATE_LIMITS.auth_login);
  if (!limit.ok) {
    return NextResponse.json(
      { error: `Too many sign-in attempts. Try again in ${Math.ceil(limit.retryAfterMs / 1000)}s.` },
      { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } },
    );
  }
  try {
    const body = await request.json();
    const user = await authenticateUser({ email: body.email, password: body.password });
    if (!user) {
      return NextResponse.json({ error: "Incorrect email or password." }, { status: 401 });
    }
    // Guest keywords from this browser/IP follow the account after sign-in.
    await claimGuestKeywords({ userId: user.id, guestIpHashValue: guestIpHash(request) }).catch(() => {});
    await establishSession(user);
    return NextResponse.json({ user });
  } catch {
    return NextResponse.json({ error: "Could not sign in. Check the server logs for details." }, { status: 503 });
  }
}
