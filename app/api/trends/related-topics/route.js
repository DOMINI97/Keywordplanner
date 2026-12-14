import { trendsRoute, readJsonBody } from "@/lib/trendsRoute";
import { fetchRelated } from "@/lib/trendsModule";

export const POST = trendsRoute(async ({ request, user }) => {
  const body = await readJsonBody(request);
  return fetchRelated({ userId: user.id, body, topics: true });
}, { bucket: "trends_lookup", fallback: "Trends related-topic lookup failed." });
