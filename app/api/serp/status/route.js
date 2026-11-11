import { NextResponse } from "next/server";
import { serpProviderStatus } from "@/lib/serp";

export async function GET() {
  return NextResponse.json(serpProviderStatus());
}
