// Internally developed keyword difficulty model (0-100).
//
// Factors (transparent weights):
//   - SERP composition: domain concentration in top results
//   - Content competition: exact-phrase matches in titles and snippets
//   - Ranking page characteristics: exact-phrase titles at top positions
//   - Referring domains / backlinks: only when a real provider supplies them.
//
// KeywordLab never invents backlink metrics. Without stored SERP results the
// model returns an insufficient-data state instead of a misleading score.

export const DIFFICULTY_WEIGHTS = {
  titleExactMatch: 0.35,
  topPositionExact: 0.2,
  snippetExactDensity: 0.2,
  domainConcentration: 0.25,
};

export const BACKLINK_WEIGHTS = {
  referringDomains: 0.4,
  backlinks: 0.2,
};

const MIN_SERP_RESULTS = 5;

export function hostnameOf(url) {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return String(url || "").toLowerCase();
  }
}

function containsExactPhrase(haystack, phrase) {
  return String(haystack || "").toLowerCase().includes(phrase);
}

// factorInputs: { serpResults: [{rank,url,title,snippet}], backlinks?: {referringDomains, backlinks} }
export function calculateDifficulty(keyword, factorInputs) {
  const phrase = String(keyword || "").toLowerCase().trim();
  const serpResults = (factorInputs?.serpResults || []).filter((row) => row && row.url && row.title);

  if (serpResults.length < MIN_SERP_RESULTS) {
    return {
      state: "insufficient_data",
      score: null,
      missing: ["serp_results"],
      message: `Difficulty needs at least ${MIN_SERP_RESULTS} stored SERP results for this keyword (found ${serpResults.length}).`,
    };
  }

  const n = serpResults.length;
  const titleExact = serpResults.filter((row) => containsExactPhrase(row.title, phrase));
  const snippetExact = serpResults.filter((row) => containsExactPhrase(row.snippet, phrase) || containsExactPhrase(row.title, phrase));
  const topExact = titleExact.filter((row) => Number(row.rank) <= 3);

  const hosts = serpResults.map((row) => hostnameOf(row.url));
  const hostCounts = hosts.reduce((acc, host) => {
    acc[host] = (acc[host] || 0) + 1;
    return acc;
  }, {});
  const maxShare = Math.max(...Object.values(hostCounts)) / n;
  const baseline = 1 / n;
  const domainConcentration = n > 1 ? (maxShare - baseline) / (1 - baseline) : 0;

  const factors = {
    titleExactMatch: titleExact.length / n,
    topPositionExact: Math.min(1, topExact.length / 3),
    snippetExactDensity: snippetExact.length / n,
    domainConcentration,
  };

  const hasBacklinks = Boolean(factorInputs?.backlinks?.referringDomains || factorInputs?.backlinks?.backlinks);
  let score;
  if (hasBacklinks) {
    const logNorm = (value, max) => (value > 0 ? Math.min(1, Math.log10(1 + value) / Math.log10(1 + max)) : 0);
    factors.referringDomains = logNorm(factorInputs.backlinks.referringDomains || 0, 10000);
    factors.backlinks = logNorm(factorInputs.backlinks.backlinks || 0, 100000);
    const totalWeight = Object.values(DIFFICULTY_WEIGHTS).reduce((sum, w) => sum + w, 0) + BACKLINK_WEIGHTS.referringDomains + BACKLINK_WEIGHTS.backlinks;
    score = Object.entries({ ...DIFFICULTY_WEIGHTS, ...BACKLINK_WEIGHTS }).reduce((sum, [key, weight]) => sum + weight * (factors[key] || 0), 0) / totalWeight * 100;
  } else {
    score = Object.entries(DIFFICULTY_WEIGHTS).reduce((sum, [key, weight]) => sum + weight * factors[key], 0) * 100;
  }

  return {
    state: hasBacklinks ? "full" : "limited",
    score: Math.round(score),
    factors: Object.fromEntries(Object.entries(factors).map(([key, value]) => [key, Math.round(value * 100) / 100])),
    note: hasBacklinks
      ? "Includes real backlink data supplied by a provider."
      : "SERP-composition estimate only. Backlink data is unavailable, so referring-domain factors were not invented.",
  };
}
