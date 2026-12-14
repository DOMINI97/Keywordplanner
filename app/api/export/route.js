import { NextResponse } from "next/server";
import { buildExport, EXPORT_NOTICE } from "@/lib/export";
import { errorResponse } from "@/lib/http";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";
import { clientIp } from "@/lib/clientIp";
import { currentUser, unauthenticated } from "@/lib/apiAuth";

export async function GET(request) {
  const limit = checkRateLimit(`export:${clientIp(request)}`, RATE_LIMITS.export);
  if (!limit.ok) {
    return NextResponse.json({ error: `Too many exports. Try again in ${Math.ceil(limit.retryAfterMs / 1000)}s.` }, { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } });
  }
  const user = await currentUser();
  if (!user) return unauthenticated();
  try {
    const { searchParams } = new URL(request.url);
    const result = await buildExport({
      scope: searchParams.get("scope") || "database",
      format: searchParams.get("format") || "csv",
      id: searchParams.get("id") || "",
      query: searchParams.get("query") || "",
      country: searchParams.get("country") || "",
      language: searchParams.get("language") || "",
      userId: user.id,
    });
    return new NextResponse(result.body, {
      status: 200,
      headers: {
        "Content-Type": result.contentType,
        "Content-Disposition": `attachment; filename="${result.filename}"`,
        "X-Export-Notice": encodeURIComponent(EXPORT_NOTICE),
      },
    });
  } catch (error) {
    const { message, status } = errorResponse(error, "Could not build the export.");
    return NextResponse.json({ error: message }, { status });
  }
}
