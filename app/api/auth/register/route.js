import { NextResponse } from "next/server";
import { registerUser, establishSession } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";
import { clientIp } from "@/lib/clientIp";
import { guestIpHash } from "@/lib/guest";

export async function POST(request) {
  const limit = checkRateLimit(`auth_register:${clientIp(request)}`, RATE_LIMITS.auth_register);
  if (!limit.ok) {
    return NextResponse.json(
      { error: `Too many sign-up attempts. Try again in ${Math.ceil(limit.retryAfterMs / 1000)}s.` },
      { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } },
    );
  }
  try {
    const body = await request.json();
    const user = await registerUser({
      email: body.email,
      password: body.password,
      name: body.name,
      guestIpHashValue: guestIpHash(request),
    });
    await establishSession(user);
    return NextResponse.json({ user }, { status: 201 });
  } catch (error) {
    const { message, status } = errorResponse(error, "Could not create the account.");
    return NextResponse.json({ error: message }, { status });
  }
}
