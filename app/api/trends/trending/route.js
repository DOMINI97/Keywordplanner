import { trendsRoute } from "@/lib/trendsRoute";
import { fetchTrending } from "@/lib/trendsModule";

export const GET = trendsRoute(async ({ request, user }) => {
  const { searchParams } = new URL(request.url);
  return fetchTrending({
    userId: user.id,
    country: searchParams.get("country") || "US",
    language: searchParams.get("language") || "en",
  });
}, { bucket: "trends_lookup", fallback: "Trending searches lookup failed." });
