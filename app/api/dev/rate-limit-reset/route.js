import { NextResponse } from "next/server";
import { resetRateLimits } from "@/lib/rateLimit";
import { resetProviderBudgets } from "@/lib/providerBudget";

// Dev-only helper: clears in-memory rate-limit windows and provider request
// budgets so test runs do not wait for them to expire. Restricted to an
// explicit development/test environment — an unset NODE_ENV is denied, so a
// misconfigured deployment cannot expose it.
export async function POST() {
  if (!["development", "test"].includes(process.env.NODE_ENV)) {
    return NextResponse.json({ error: "Not available." }, { status: 404 });
  }
  resetRateLimits();
  resetProviderBudgets();
  return NextResponse.json({ ok: true });
}
