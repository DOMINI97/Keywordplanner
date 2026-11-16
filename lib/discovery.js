import { prisma } from "./db";
import { normalizeTerm } from "./keywords";
import { isKnownMarket } from "./markets";
import { isKnownLanguage } from "./languages";
import { listProviderIds, collectFromProvider, getProvider } from "./providers";

export const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_SUGGESTIONS = 300;
export const MAX_BULK_SEEDS = 10;
export const DISCOVERY_NOTICE =
  "Suggestions show what search engines and local generators produce for the seed. They are not confirmed Google searches and carry no search volume.";

// Accepts a single seed or a list; one seed per line or comma-separated.
export function parseSeeds(input, max = MAX_BULK_SEEDS) {
  const raw = Array.isArray(input) ? input : String(input || "").split(/[\n,]/);
  const seen = new Set();
  const seeds = [];
  for (const entry of raw) {
    const term = normalizeTerm(entry);
    if (term.length < 2 || term.length > 80 || seen.has(term)) continue;
    seen.add(term);
    seeds.push(term);
    if (seeds.length >= max) break;
  }
  if (seeds.length === 0) {
    throw new Error("Enter a seed keyword between 2 and 80 characters.");
  }
  return seeds;
}

export function cacheIsFresh(snapshot, now = Date.now(), ttlMs = CACHE_TTL_MS) {
  if (!snapshot) return false;
  const fetchedAt = new Date(snapshot.fetchedAt).getTime();
  return Number.isFinite(fetchedAt) && now - fetchedAt < ttlMs;
}

export function validSuggestionTerm(term) {
  return term.length >= 2 && term.length <= 120;
}

export function mergeSuggestions(buckets, { seed, seeds } = {}) {
  const dropSeeds = new Set(
    (Array.isArray(seeds) && seeds.length > 0 ? seeds : seed ? [seed] : []).map(normalizeTerm).filter(Boolean),
  );
  const merged = new Map();
  for (const bucket of buckets) {
    const term = normalizeTerm(bucket.term);
    if (!validSuggestionTerm(term) || dropSeeds.has(term)) continue;
    const existing = merged.get(term) || { term, sources: new Set(), kinds: new Set(), seeds: new Set() };
    existing.sources.add(bucket.source);
    if (bucket.kind) existing.kinds.add(bucket.kind);
    if (bucket.seed) existing.seeds.add(normalizeTerm(bucket.seed));
    merged.set(term, existing);
  }
  return [...merged.values()].map((entry) => ({
    term: entry.term,
    sources: [...entry.sources],
    kinds: [...entry.kinds],
    ...(entry.seeds.size > 0 ? { seeds: [...entry.seeds] } : {}),
  }));
}

export function rankSuggestions(suggestions, max = MAX_SUGGESTIONS) {
  const ranked = [...suggestions].sort((a, b) => {
    if (b.sources.length !== a.sources.length) return b.sources.length - a.sources.length;
    return a.term.localeCompare(b.term);
  });
  return ranked.slice(0, max);
}

function spacingDelay(lastNetworkCallAt, spacingMs, now = Date.now()) {
  if (lastNetworkCallAt === null) return 0;
  return Math.max(0, spacingMs - (now - lastNetworkCallAt));
}

export function modesCacheKey(modes) {
  const known = ["related", "questions", "alphabet"];
  const active = known.filter((mode) => (modes || []).includes(mode));
  return active.length > 0 ? active.join(",") : "related";
}

async function collectSeedBuckets(seed, { country, language, providerIds, modes, spacingMs }) {
  const buckets = [];
  const providerStatus = [];
  let lastNetworkCallAt = null;

  for (const providerId of providerIds) {
    const provider = getProvider(providerId);
    let status;
    let rawTerms;
    const modesKey = modesCacheKey(modes);

    const snapshot = await prisma.suggestionSnapshot.findUnique({
      where: { provider_seed_language_country_modes: { provider: providerId, seed, language, country, modes: modesKey } },
    });

    if (cacheIsFresh(snapshot)) {
      rawTerms = snapshot.terms;
      status = { id: providerId, label: provider.label, status: "cached", count: rawTerms.length };
    } else {
      if (providerId !== "local_combinations") {
        await new Promise((resolve) => setTimeout(resolve, spacingDelay(lastNetworkCallAt, spacingMs)));
      }
      const result = await collectFromProvider(providerId, { seed, country, language, modes: modes || [] });
      lastNetworkCallAt = Date.now();
      if (result.ok) {
        rawTerms = result.terms;
        status = { id: providerId, label: provider.label, status: "ok", count: rawTerms.length };
        await prisma.suggestionSnapshot.upsert({
          where: { provider_seed_language_country_modes: { provider: providerId, seed, language, country, modes: modesKey } },
          update: { terms: rawTerms, fetchedAt: new Date() },
          create: { provider: providerId, seed, language, country, modes: modesKey, terms: rawTerms },
        });
      } else {
        rawTerms = [];
        status = {
          id: providerId,
          label: provider.label,
          status: "failed",
          count: 0,
          error: result.error || "unavailable",
        };
      }
      await prisma.apiUsage.create({
        data: {
          provider: providerId,
          endpoint: `suggestions:${country}/${language}`,
          status: result.status || 0,
          cached: false,
        },
      });
    }

    for (const entry of rawTerms) {
      buckets.push({ term: entry.term, source: providerId, kind: entry.kind, seed });
    }
    providerStatus.push(status);
  }

  return { buckets, providerStatus };
}

// Aggregate per-seed provider statuses into one chip per provider:
// "Google Autocomplete: 8 ok · 2 cached · 1 failed".
export function aggregateProviderStatuses(seedStatuses) {
  const aggregated = new Map();
  for (const statuses of seedStatuses) {
    for (const status of statuses) {
      const entry = aggregated.get(status.id) || { id: status.id, label: status.label, counts: {} };
      entry.counts[status.status] = (entry.counts[status.status] || 0) + 1;
      aggregated.set(status.id, entry);
    }
  }
  return [...aggregated.values()].map((entry) => ({
    id: entry.id,
    label: entry.label,
    status: entry.counts.failed > 0 && (entry.counts.ok || 0) + (entry.counts.cached || 0) === 0 ? "failed" : "ok",
    summary: Object.entries(entry.counts)
      .map(([state, count]) => `${count} ${state}`)
      .join(" · "),
    counts: entry.counts,
  }));
}

export async function runBulkDiscovery({ seeds, country, language = "en", providers, modes, spacingMs = 150 }) {
  if (!isKnownMarket(country)) {
    throw new Error("Choose a supported market.");
  }
  if (!isKnownLanguage(language)) {
    throw new Error("Choose a supported language.");
  }
  const seedList = parseSeeds(seeds);
  const requestedProviders = Array.isArray(providers) ? providers.filter((id) => getProvider(id)) : listProviderIds();

  const buckets = [];
  const seedStatuses = [];
  for (const seed of seedList) {
    const { buckets: seedBuckets, providerStatus } = await collectSeedBuckets(seed, {
      country,
      language,
      providerIds: requestedProviders,
      modes,
      spacingMs,
    });
    buckets.push(...seedBuckets);
    seedStatuses.push(providerStatus);
  }

  const suggestions = rankSuggestions(mergeSuggestions(buckets, { seeds: seedList }));

  return {
    seeds: seedList,
    seed: seedList[0],
    country,
    language,
    suggestions,
    providers: seedList.length === 1 ? seedStatuses[0] : aggregateProviderStatuses(seedStatuses),
    seedProviders: seedList.length === 1 ? undefined : seedStatuses.map((statuses, index) => ({ seed: seedList[index], providers: statuses })),
    notice: DISCOVERY_NOTICE,
  };
}

export async function runDiscovery({ seed, country, language = "en", providers, modes, spacingMs = 150 }) {
  return runBulkDiscovery({ seeds: [seed], country, language, providers, modes, spacingMs });
}
