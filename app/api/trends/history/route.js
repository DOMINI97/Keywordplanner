import { trendsRoute } from "@/lib/trendsRoute";
import { storedTrendsForKeyword, trendsHistory } from "@/lib/trendsModule";

// GET /api/trends/history
//   ?term=...&country=US&language=en  → stored data for one keyword
//   (no term)                          → paginated collection audit trail
export const GET = trendsRoute(async ({ request, user }) => {
  const { searchParams } = new URL(request.url);
  const term = searchParams.get("term");
  if (term) {
    return storedTrendsForKeyword({
      userId: user.id,
      term,
      country: (searchParams.get("country") || "US").toUpperCase(),
      language: searchParams.get("language") || "en",
    });
  }
  return trendsHistory({
    userId: user.id,
    limit: searchParams.get("limit") || 20,
    offset: searchParams.get("offset") || 0,
  });
}, { bucket: "trends_lookup", fallback: "Trends history lookup failed." });
