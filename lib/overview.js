export function buildOverview(counts) {
  return {
    researchedKeywords: counts.keywords ?? 0,
    savedKeywords: counts.saved ?? 0,
    projects: counts.projects ?? 0,
    recentKeywords: counts.recentKeywords ?? [],
    opportunities: [],
    trendSeries: [],
    activity: counts.activity ?? [],
    integrations: counts.integrations ?? [],
    notice:
      "Opportunity scores and search volumes stay empty until a real provider returns them. Counts are local database records only.",
  };
}

export function integrationStatus() {
  return [
    {
      id: "google_ads",
      name: "Google Ads Keyword Planner",
      configured: Boolean(process.env.GOOGLE_ADS_CUSTOMER_ID && process.env.GOOGLE_ADS_CLIENT_ID && process.env.GOOGLE_ADS_CLIENT_SECRET && process.env.GOOGLE_ADS_REFRESH_TOKEN),
      required: false,
      note: "Optional. Not queried unless credentials and permissions are configured.",
    },
    {
      id: "database",
      name: "Local PostgreSQL",
      configured: Boolean(process.env.DATABASE_URL),
      required: true,
      note: "Primary store for projects, keywords, and cached results.",
    },
  ];
}
