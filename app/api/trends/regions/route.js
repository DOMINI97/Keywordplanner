import { trendsRoute, readJsonBody } from "@/lib/trendsRoute";
import { fetchRegions } from "@/lib/trendsModule";

export const POST = trendsRoute(async ({ request, user }) => {
  const body = await readJsonBody(request);
  return fetchRegions({ userId: user.id, body });
}, { bucket: "trends_lookup", fallback: "Trends region lookup failed." });
