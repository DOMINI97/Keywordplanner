import { prisma } from "./db";
import { normalizeTerm } from "./keywords";
import { isKnownMarket } from "./markets";
import { isKnownLanguage } from "./languages";
import { listProviderIds, collectFromProvider, getProvider } from "./providers";

export const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_SUGGESTIONS = 300;
export const DISCOVERY_NOTICE =
  "Suggestions show what search engines and local generators produce for the seed. They are not confirmed Google searches and carry no search volume.";

export function cacheIsFresh(snapshot, now = Date.now(), ttlMs = CACHE_TTL_MS) {
  if (!snapshot) return false;
  const fetchedAt = new Date(snapshot.fetchedAt).getTime();
  return Number.isFinite(fetchedAt) && now - fetchedAt < ttlMs;
}

export function validSuggestionTerm(term) {
  return term.length >= 2 && term.length <= 120;
}

export function mergeSuggestions(buckets, { seed }) {
  const normalizedSeed = normalizeTerm(seed);
  const merged = new Map();
  for (const bucket of buckets) {
    const term = normalizeTerm(bucket.term);
    if (!validSuggestionTerm(term) || term === normalizedSeed) continue;
    const existing = merged.get(term) || { term, sources: new Set(), kinds: new Set() };
    existing.sources.add(bucket.source);
    if (bucket.kind) existing.kinds.add(bucket.kind);
    merged.set(term, existing);
  }
  return [...merged.values()].map((entry) => ({
    term: entry.term,
    sources: [...entry.sources],
    kinds: [...entry.kinds],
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

export async function runDiscovery({ seed, country, language = "en", providers, modes, now = Date.now(), spacingMs = 150 }) {
  const normalizedSeed = normalizeTerm(seed);
  if (normalizedSeed.length < 2 || normalizedSeed.length > 80) {
    throw new Error("Enter a seed keyword between 2 and 80 characters.");
  }
  if (!isKnownMarket(country)) {
    throw new Error("Choose a supported market.");
  }
  if (!isKnownLanguage(language)) {
    throw new Error("Choose a supported language.");
  }

  const requestedProviders = Array.isArray(providers) ? providers.filter((id) => getProvider(id)) : listProviderIds();

  const buckets = [];
  const providerStatus = [];
  let lastNetworkCallAt = null;

  for (const providerId of requestedProviders) {
    const provider = getProvider(providerId);
    let status;
    let rawTerms;
    const modesKey = modesCacheKey(modes);

    const snapshot = await prisma.suggestionSnapshot.findUnique({
      where: { provider_seed_language_country_modes: { provider: providerId, seed: normalizedSeed, language, country, modes: modesKey } },
    });

    if (cacheIsFresh(snapshot, now)) {
      rawTerms = snapshot.terms;
      status = { id: providerId, label: provider.label, status: "cached", count: rawTerms.length };
    } else {
      if (providerId !== "local_combinations") {
        await new Promise((resolve) => setTimeout(resolve, spacingDelay(lastNetworkCallAt, spacingMs)));
      }
      const result = await collectFromProvider(providerId, { seed: normalizedSeed, country, language, modes: modes || [] });
      lastNetworkCallAt = Date.now();
      if (result.ok) {
        rawTerms = result.terms;
        status = { id: providerId, label: provider.label, status: "ok", count: rawTerms.length };
        await prisma.suggestionSnapshot.upsert({
          where: { provider_seed_language_country_modes: { provider: providerId, seed: normalizedSeed, language, country, modes: modesKey } },
          update: { terms: rawTerms, fetchedAt: new Date() },
          create: { provider: providerId, seed: normalizedSeed, language, country, modes: modesKey, terms: rawTerms },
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
      buckets.push({ term: entry.term, source: providerId, kind: entry.kind });
    }
    providerStatus.push(status);
  }

  const suggestions = rankSuggestions(mergeSuggestions(buckets, { seed: normalizedSeed }));

  return {
    seed: normalizedSeed,
    country,
    language,
    suggestions,
    providers: providerStatus,
    notice: DISCOVERY_NOTICE,
  };
}
