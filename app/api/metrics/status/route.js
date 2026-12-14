import { NextResponse } from "next/server";
import { adsCredentials, OPTIONAL_ENV_VARS, REQUIRED_ENV_VARS } from "@/lib/providers/googleAds";
import { dataForSeoCredentials } from "@/lib/providers/dataForSeo";
import { currentUser, unauthenticated } from "@/lib/apiAuth";

export async function GET() {
  const user = await currentUser();
  if (!user) return unauthenticated();
  const { missing, configured } = adsCredentials();
  const dataForSeo = dataForSeoCredentials();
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
        envVars: [...REQUIRED_ENV_VARS, OPTIONAL_ENV_VARS.loginCustomerId],
        missing,
        note: "Verified search volume, competition, and bid estimates. Never queried until every required credential is present.",
      },
      {
        id: "dataforseo",
        name: "DataForSEO (live Google SERPs, keyword data and difficulty)",
        configured: dataForSeo.configured,
        credentials: {
          DATAFORSEO_LOGIN: Boolean(process.env.DATAFORSEO_LOGIN),
          DATAFORSEO_PASSWORD: Boolean(process.env.DATAFORSEO_PASSWORD),
          DATAFORSEO_API_KEY: Boolean(process.env.DATAFORSEO_API_KEY),
        },
        envVars: ["DATAFORSEO_LOGIN", "DATAFORSEO_PASSWORD", "DATAFORSEO_API_KEY"],
        missing: dataForSeo.missing,
        note: "Adds live Google organic SERPs, third-party search volume/competition/CPC and DataForSEO Labs keyword difficulty. Use DATAFORSEO_LOGIN + DATAFORSEO_PASSWORD, or DATAFORSEO_API_KEY as login:password (or its Base64 form). Requests are budgeted and never run without credentials.",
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
