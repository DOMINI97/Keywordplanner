import { trendsRoute, readJsonBody } from "@/lib/trendsRoute";
import { fetchInterest } from "@/lib/trendsModule";

export const POST = trendsRoute(async ({ request, user }) => {
  const body = await readJsonBody(request);
  const result = await fetchInterest({ userId: user.id, body });
  return {
    ...result,
    defaultNotice:
      "Google Trends interest is a relative popularity index (0–100) per request, not search volume. It must not be compared across separately normalized requests.",
  };
}, { bucket: "trends_lookup", fallback: "Trends interest lookup failed." });
