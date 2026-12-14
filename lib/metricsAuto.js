import { after } from "next/server";
import { fetchTermMetrics } from "./metrics";

// Refresh metrics after the save response has been sent. Next.js `after` keeps
// the request alive long enough to finish the work without making the user wait
// for provider latency (or a broken OAuth token) before the keyword appears.
export function scheduleMetricsRefresh({ terms, country, language, userId, guestIpHash }) {
  const clean = [...new Set((Array.isArray(terms) ? terms : [terms]).map((term) => String(term || "").trim()).filter(Boolean))];
  if (clean.length === 0) return false;

  const work = async () => {
    for (const [index, term] of clean.entries()) {
      if (index > 0) {
        await new Promise((resolve) => setTimeout(resolve, 350));
      }
      try {
        await fetchTermMetrics({ terms: [term], country, language, userId, guestIpHash, createMissing: false });
      } catch (error) {
        // Metrics are best-effort: the saved keyword must never fail because a
        // provider is unavailable, and missing data stays explicitly missing.
        console.warn("[metrics-auto] refresh failed", {
          term,
          message: String(error?.message || error).slice(0, 300),
        });
      }
    }
  };

  try {
    after(work);
    return true;
  } catch {
    // Called outside a Next.js request scope (tests or scripts); skip quietly.
    return false;
  }
}
