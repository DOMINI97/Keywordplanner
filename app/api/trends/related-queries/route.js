import { trendsRoute, readJsonBody } from "@/lib/trendsRoute";
import { fetchRelated } from "@/lib/trendsModule";

export const POST = trendsRoute(async ({ request, user }) => {
  const body = await readJsonBody(request);
  return fetchRelated({ userId: user.id, body });
}, { bucket: "trends_lookup", fallback: "Trends related-query lookup failed." });
