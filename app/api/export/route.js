import { NextResponse } from "next/server";
import { buildExport, EXPORT_NOTICE } from "@/lib/export";
import { checkRateLimit, RATE_LIMITS } from "@/lib/rateLimit";

export async function GET(request) {
  const limit = checkRateLimit("export", RATE_LIMITS.export);
  if (!limit.ok) {
    return NextResponse.json({ error: `Too many exports. Try again in ${Math.ceil(limit.retryAfterMs / 1000)}s.` }, { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } });
  }
  try {
    const { searchParams } = new URL(request.url);
    const result = await buildExport({
      scope: searchParams.get("scope") || "database",
      format: searchParams.get("format") || "csv",
      id: searchParams.get("id") || "",
      query: searchParams.get("query") || "",
      country: searchParams.get("country") || "",
      language: searchParams.get("language") || "",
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
    const message = error instanceof Error ? error.message : "Could not build the export.";
    const status = message.startsWith("Select") || message.startsWith("Choose") || message.startsWith("Project") ? 400 : 503;
    return NextResponse.json({ error: message }, { status });
  }
}
