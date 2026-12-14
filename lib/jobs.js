import { prisma } from "./db";
import { normalizeTerm } from "./keywords";
import { isKnownMarket } from "./markets";
import { isKnownLanguage } from "./languages";
import { fetchTermMetrics, METRICS_NOTICE } from "./metrics";

export const JOB_TYPES = {
  metrics_refresh: "Refresh metrics for one keyword",
  trends_refresh: "Refresh Google Trends interest for one keyword",
};

const REQUEST_SPACING_MS = 300;

export async function createJob({ type, term, country = "US", language = "en", userId }) {
  if (!JOB_TYPES[type]) {
    throw new Error("Unknown job type.");
  }
  const clean = normalizeTerm(term);
  if (clean.length < 2 || clean.length > 120) {
    throw new Error("Enter a keyword between 2 and 120 characters.");
  }
  if (!isKnownMarket(country)) {
    throw new Error("Choose a supported market.");
  }
  if (!isKnownLanguage(language)) {
    throw new Error("Choose a supported language.");
  }
  const job = await prisma.keywordResearchJob.create({
    data: {
      query: clean,
      market: country,
      provider: type,
      status: "queued",
      error: null,
      userId: userId || null,
    },
  });
  return job;
}

export async function listJobs({ limit = 30, userId } = {}) {
  const jobs = await prisma.keywordResearchJob.findMany({
    orderBy: { createdAt: "desc" },
    take: Math.min(Number(limit) || 30, 100),
    where: { provider: { in: Object.keys(JOB_TYPES) }, ...(userId ? { userId } : {}) },
  });
  return {
    jobs: jobs.map((job) => ({
      id: job.id,
      type: job.provider,
      query: job.query,
      market: job.market,
      status: job.status,
      error: job.error,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
    })),
    queued: jobs.filter((job) => job.status === "queued").length,
  };
}

// Processes queued jobs sequentially with provider-friendly spacing. Runs in
// the request handler (no daemon): the UI calls /api/jobs/run after queueing.
export async function runQueuedJobs({ limit = 5, userId } = {}) {
  const queued = await prisma.keywordResearchJob.findMany({
    where: { status: "queued", provider: { in: Object.keys(JOB_TYPES) }, ...(userId ? { userId } : {}) },
    orderBy: { createdAt: "asc" },
    take: Math.min(Number(limit) || 5, 10),
  });
  const processed = [];
  for (const job of queued) {
    const language = "en";
    await prisma.keywordResearchJob.update({ where: { id: job.id }, data: { status: "running" } });
    let outcome;
    try {
      if (job.provider === "metrics_refresh") {
        const result = await fetchTermMetrics({ terms: [job.query], country: job.market, language, userId: job.userId });
        const summary = result.terms[0] || {};
        const fetched = Object.entries(summary).filter(([field, value]) => field !== "monthlySearchVolumes" && value).length;
        outcome = {
          status: "stored",
          error: fetched === 0 ? "No provider returned data for this keyword. Metrics stay unavailable until a provider is configured." : null,
          provider: job.provider,
        };
      } else if (job.provider === "trends_refresh") {
        const { refreshTrends } = await import("./trends");
        const result = await refreshTrends({ term: job.query, country: job.market, language, userId: job.userId });
        outcome = result.ok
          ? { status: "stored", error: null, provider: job.provider }
          : { status: "failed", error: result.error, provider: job.provider };
      }
    } catch (error) {
      outcome = { status: "failed", error: String(error?.message || error), provider: job.provider };
    }
    await prisma.keywordResearchJob.update({
      where: { id: job.id },
      data: { status: outcome.status, error: outcome.error, provider: outcome.provider },
    });
    processed.push({ id: job.id, type: job.provider, query: job.query, market: job.market, status: outcome.status, error: outcome.error });
    if (processed.length < queued.length) {
      await new Promise((resolve) => setTimeout(resolve, REQUEST_SPACING_MS));
    }
  }
  return {
    processed,
    notice: `Processed ${processed.length} queued job(s). Background jobs run in-process with provider-friendly spacing; failures keep their error message.`,
    metricsNotice: METRICS_NOTICE,
  };
}
