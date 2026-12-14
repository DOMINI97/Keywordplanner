import { after } from "next/server";
import { analyzeCompetitionKeywords } from "./competition";

// Analyse organic competition after the save response is sent. SERP snapshots
// are cached for six hours, so repeated saves do not trigger paid lookups.
export function scheduleCompetitionRefresh({ terms, country, language, userId, guestIpHash }) {
  const clean = [...new Set((Array.isArray(terms) ? terms : [terms]).map((term) => String(term || "").trim()).filter(Boolean))];
  if (clean.length === 0) return false;

  const work = async () => {
    try {
      await analyzeCompetitionKeywords({
        terms: clean,
        country,
        language,
        userId,
        guestIpHash,
        forceSerp: false,
        refreshAds: false,
      });
    } catch (error) {
      console.warn("[competition-auto] analysis failed", {
        terms: clean.join(", ").slice(0, 200),
        message: String(error?.message || error).slice(0, 300),
      });
    }
  };

  try {
    after(work);
    return true;
  } catch {
    // Called outside a request scope (tests/scripts); skip quietly.
    return false;
  }
}
