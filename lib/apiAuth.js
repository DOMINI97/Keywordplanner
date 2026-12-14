import { NextResponse } from "next/server";
import { getSessionUser } from "./auth";

// Route-handler helper: middleware already blocks unauthenticated API calls,
// but each handler re-checks so direct invocations and tests stay safe.
export async function currentUser() {
  return getSessionUser();
}

export function unauthenticated() {
  return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
}
