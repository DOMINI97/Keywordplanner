import { NextResponse } from "next/server";
import { adsCredentials, OPTIONAL_ENV_VARS, REQUIRED_ENV_VARS } from "@/lib/providers/googleAds";

export async function GET() {
  const { missing, configured } = adsCredentials();
  const credentials = Object.fromEntries(REQUIRED_ENV_VARS.map((envVar) => [envVar, !missing.includes(envVar)]));
  return NextResponse.json({
    providers: [
      {
        id: "google_ads",
        name: "Google Ads Keyword Planning",
        configured,
        credentials: {
          ...credentials,
          [OPTIONAL_ENV_VARS.loginCustomerId]: Boolean(process.env[OPTIONAL_ENV_VARS.loginCustomerId]),
        },
        missing,
        note: "Verified search volume, competition, and bid estimates. Never queried until every required credential is present.",
      },
      {
        id: "google_trends",
        name: "Google Trends interest",
        configured: true,
        note: "Free unofficial endpoint. Returns relative interest (0-100), never search volume. May be rate-limited.",
      },
    ],
    notice: "Credentials are read from environment variables only and are never returned or stored in the database.",
  });
}
