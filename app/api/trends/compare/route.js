import { trendsRoute, readJsonBody } from "@/lib/trendsRoute";
import { fetchInterest } from "@/lib/trendsModule";

export const POST = trendsRoute(async ({ request, user }) => {
  const body = await readJsonBody(request);
  const result = await fetchInterest({ userId: user.id, body, compare: true });
  return {
    ...result,
    defaultNotice:
      "Compared keywords share one 0–100 normalization within this request. A score of 50 means half the interest of the strongest keyword in this comparison, never half the search volume.",
  };
}, { bucket: "trends_lookup", fallback: "Trends comparison failed." });
