import { trendsRoute, readJsonBody } from "@/lib/trendsRoute";
import { fetchSuggestions } from "@/lib/trendsModule";

export const POST = trendsRoute(async ({ request, user }) => {
  const body = await readJsonBody(request);
  return fetchSuggestions({ userId: user.id, body });
}, { bucket: "trends_lookup", fallback: "Trends suggestions lookup failed." });
