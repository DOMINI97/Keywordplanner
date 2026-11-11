import { NextResponse } from "next/server";
import { aggregateDomains } from "@/lib/serp";

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const limit = Math.min(Math.max(Number(searchParams.get("limit")) || 50, 1), 200);
    const domains = await aggregateDomains({ limit });
    return NextResponse.json({
      domains,
      notice: "Domains are aggregated from every stored SERP snapshot (live provider, imported, and user-supplied data combined).",
    });
  } catch {
    return NextResponse.json({ error: "Domain aggregation failed." }, { status: 503 });
  }
}
