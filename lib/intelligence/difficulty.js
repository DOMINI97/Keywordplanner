// Internally developed SEO competition model (0-100).
//
// This is an estimate of organic search difficulty, not a Google metric. It
// reuses stored top-10 SERP results and only includes backlink/authority factors
// when a real provider supplies them. Missing factors are never replaced with
// invented values: the remaining weights are re-normalised and the result
// reports lower confidence.
//
// Suggested weights (from the product brief):
//   - Backlink strength          30%
//   - Domain/page authority      25%
//   - Content quality/relevance  20%
//   - SERP competition           15%
//   - Exact keyword targeting    10%

export const SEO_DIFFICULTY_WEIGHTS = {
  backlinkStrength: 0.3,
  authority: 0.25,
  contentRelevance: 0.2,
  serpCompetition: 0.15,
  exactTargeting: 0.1,
};

// Kept for callers that imported the older name.
export const DIFFICULTY_WEIGHTS = SEO_DIFFICULTY_WEIGHTS;

export const BACKLINK_WEIGHTS = {
  referringDomains: 0.4,
  backlinks: 0.2,
};

export const MIN_SERP_RESULTS = 5;
export const MAX_SERP_RESULTS = 10;

export const SEO_DIFFICULTY_BANDS = [
  { key: "very_easy", label: "Very Easy", min: 0, max: 20 },
  { key: "easy", label: "Easy", min: 21, max: 40 },
  { key: "medium", label: "Medium", min: 41, max: 60 },
  { key: "hard", label: "Hard", min: 61, max: 80 },
  { key: "very_hard", label: "Very Hard", min: 81, max: 100 },
];

const STOP_WORDS = new Set([
  "a", "an", "the", "for", "of", "to", "in", "on", "with", "and", "or", "is", "are",
]);

export function classifySeoDifficulty(score) {
  if (score === null || score === undefined || !Number.isFinite(Number(score))) {
    return { key: "not_analyzed", label: "Not analyzed", min: null, max: null };
  }
  const value = Math.max(0, Math.min(100, Number(score)));
  const band = SEO_DIFFICULTY_BANDS.find((entry) => value >= entry.min && value <= entry.max);
  return band || SEO_DIFFICULTY_BANDS[SEO_DIFFICULTY_BANDS.length - 1];
}

export function hostnameOf(url) {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return String(url || "").toLowerCase();
  }
}

function normaliseText(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokensOf(value) {
  return normaliseText(value)
    .split(" ")
    .filter((token) => token.length >= 2 && !STOP_WORDS.has(token));
}

function containsExactPhrase(haystack, phrase) {
  if (!phrase) return false;
  const clean = ` ${normaliseText(haystack)} `;
  return clean.includes(` ${phrase} `);
}

function isHomepage(url) {
  try {
    const parsed = new URL(url);
    return parsed.pathname === "" || parsed.pathname === "/";
  } catch {
    return false;
  }
}

function finiteOrNull(value) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function average(values) {
  const usable = values.filter((value) => Number.isFinite(value));
  if (usable.length === 0) return null;
  return usable.reduce((sum, value) => sum + value, 0) / usable.length;
}

function logNorm(value, max) {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.min(1, Math.log10(1 + value) / Math.log10(1 + max));
}

function authorityFromInputs(serpResults, factorInputs) {
  const supplied = factorInputs?.authority || {};
  const suppliedDa = finiteOrNull(supplied.domainAuthority ?? factorInputs?.backlinks?.domainAuthority);
  const suppliedPa = finiteOrNull(supplied.pageAuthority ?? factorInputs?.backlinks?.pageAuthority);
  const rowDa = average(serpResults.map((row) => finiteOrNull(row.domainAuthority)));
  const rowPa = average(serpResults.map((row) => finiteOrNull(row.pageAuthority)));
  const da = suppliedDa ?? rowDa;
  const pa = suppliedPa ?? rowPa;
  if (da === null && pa === null) return { available: false, value: null, domainAuthority: null, pageAuthority: null };
  const values = [da, pa].filter((value) => value !== null).map((value) => Math.max(0, Math.min(100, value)) / 100);
  return {
    available: true,
    value: values.reduce((sum, value) => sum + value, 0) / values.length,
    domainAuthority: da,
    pageAuthority: pa,
  };
}

function backlinkStrengthFromInputs(factorInputs) {
  const referringDomains = finiteOrNull(factorInputs?.backlinks?.referringDomains);
  const backlinks = finiteOrNull(factorInputs?.backlinks?.backlinks);
  if (referringDomains === null && backlinks === null) {
    return { available: false, value: null, referringDomains: null, backlinks: null };
  }
  const parts = [];
  if (referringDomains !== null) parts.push(logNorm(referringDomains, 10000));
  if (backlinks !== null) parts.push(logNorm(backlinks, 100000));
  return {
    available: true,
    value: parts.reduce((sum, value) => sum + value, 0) / parts.length,
    referringDomains,
    backlinks,
  };
}

// factorInputs: {
//   serpResults: [{rank,url,title,snippet}],
//   backlinks?: {referringDomains, backlinks, domainAuthority?, pageAuthority?},
//   authority?: {domainAuthority, pageAuthority}
// }
export function calculateDifficulty(keyword, factorInputs) {
  const phrase = normaliseText(keyword);
  const tokens = tokensOf(keyword);
  const serpResults = (Array.isArray(factorInputs?.serpResults) ? factorInputs.serpResults : [])
    .filter((row) => row && row.url && row.title)
    .sort((a, b) => Number(a.rank || 99) - Number(b.rank || 99))
    .slice(0, MAX_SERP_RESULTS);

  if (serpResults.length < MIN_SERP_RESULTS) {
    return {
      state: "insufficient_data",
      score: null,
      label: "Not analyzed",
      labelKey: "not_analyzed",
      confidence: "none",
      missing: ["serp_results"],
      availableSignals: [],
      message: `SEO difficulty needs at least ${MIN_SERP_RESULTS} stored SERP results for this keyword (found ${serpResults.length}).`,
      note: "Backlink and authority factors were not invented; there were not enough organic results to score.",
      methodology: SEO_METHODOLOGY,
    };
  }

  const n = serpResults.length;
  const hosts = serpResults.map((row) => hostnameOf(row.url));
  const hostCounts = hosts.reduce((acc, host) => {
    acc[host] = (acc[host] || 0) + 1;
    return acc;
  }, {});
  const uniqueDomains = Object.keys(hostCounts).length;
  const maxShare = Math.max(...Object.values(hostCounts)) / n;
  const baseline = 1 / n;
  const domainConcentration = n > 1 ? Math.max(0, (maxShare - baseline) / (1 - baseline)) : 0;
  const homepageCount = serpResults.filter((row) => isHomepage(row.url)).length;
  const articleCount = n - homepageCount;

  const titleExact = serpResults.filter((row) => containsExactPhrase(row.title, phrase));
  const urlExact = serpResults.filter((row) => containsExactPhrase(String(row.url || "").replace(/[^\p{L}\p{N}]+/gu, " "), phrase));
  const snippetExact = serpResults.filter((row) => containsExactPhrase(row.snippet, phrase));
  const topThree = serpResults.filter((row) => Number(row.rank) <= 3);
  const topThreeExact = topThree.filter((row) => containsExactPhrase(row.title, phrase));

  // Content relevance: title/snippet keyword coverage plus snippet depth. If a
  // provider omits snippets, score only the title so missing data is not
  // treated as zero.
  let relevanceSum = 0;
  let snippetSamples = 0;
  for (const row of serpResults) {
    const titleTokens = new Set(tokensOf(row.title));
    let titleCoverage = 0;
    for (const token of tokens) if (titleTokens.has(token)) titleCoverage += 1;
    titleCoverage = tokens.length > 0 ? titleCoverage / tokens.length : 0;

    const snippetWords = tokensOf(row.snippet);
    if (snippetWords.length > 0) {
      snippetSamples += 1;
      const snippetTokens = new Set(snippetWords);
      let snippetCoverage = 0;
      for (const token of tokens) if (snippetTokens.has(token)) snippetCoverage += 1;
      snippetCoverage = tokens.length > 0 ? snippetCoverage / tokens.length : 0;
      const depth = Math.min(1, snippetWords.length / 25);
      relevanceSum += 0.55 * titleCoverage + 0.3 * snippetCoverage + 0.15 * depth;
    } else {
      relevanceSum += titleCoverage;
    }
  }
  const contentRelevance = n > 0 ? relevanceSum / n : 0;

  // Exact targeting: exact phrase in title weighs most, then URL/snippet.
  const exactTargeting =
    0.6 * (titleExact.length / n) +
    0.2 * (urlExact.length / n) +
    0.2 * (snippetExact.length / n);

  // SERP competition: concentrated domains, homepage dominance and exact-title
  // top results are harder to displace. This is a SERP-composition signal, not
  // an authority metric.
  const serpCompetition =
    0.35 * domainConcentration +
    0.25 * (1 - uniqueDomains / n) +
    0.2 * (homepageCount / n) +
    0.2 * (topThreeExact.length / Math.max(1, topThree.length));

  const backlinks = backlinkStrengthFromInputs(factorInputs);
  const authority = authorityFromInputs(serpResults, factorInputs);

  const normalised = {
    backlinkStrength: backlinks.available ? backlinks.value : null,
    authority: authority.available ? authority.value : null,
    contentRelevance: Math.max(0, Math.min(1, contentRelevance)),
    serpCompetition: Math.max(0, Math.min(1, serpCompetition)),
    exactTargeting: Math.max(0, Math.min(1, exactTargeting)),
  };

  const available = Object.entries(normalised).filter(([, value]) => value !== null);
  const totalWeight = available.reduce((sum, [key]) => sum + SEO_DIFFICULTY_WEIGHTS[key], 0);
  const score = totalWeight > 0
    ? Math.round((available.reduce((sum, [key, value]) => sum + SEO_DIFFICULTY_WEIGHTS[key] * value, 0) / totalWeight) * 100)
    : null;

  const band = classifySeoDifficulty(score);
  const hasExternalData = backlinks.available || authority.available;
  const confidence = backlinks.available && authority.available ? "high" : hasExternalData ? "medium" : "low";
  const missing = [];
  if (!backlinks.available) missing.push("backlinks");
  if (!authority.available) missing.push("authority");

  const factorDetails = {};
  for (const [key, weight] of Object.entries(SEO_DIFFICULTY_WEIGHTS)) {
    const value = normalised[key];
    factorDetails[key] = {
      weight,
      available: value !== null,
      normalized: value === null ? null : Math.round(value * 100),
      points: value === null || totalWeight === 0 ? null : Math.round((weight / totalWeight) * value * 100),
    };
  }

  return {
    state: hasExternalData ? "full" : "limited",
    score,
    label: band.label,
    labelKey: band.key,
    confidence,
    missing,
    availableSignals: available.map(([key]) => key),
    factors: Object.fromEntries(
      Object.entries(normalised).map(([key, value]) => [key, value === null ? null : Math.round(value * 100) / 100]),
    ),
    factorDetails,
    weightsUsed: Object.fromEntries(
      available.map(([key]) => [key, Math.round((SEO_DIFFICULTY_WEIGHTS[key] / totalWeight) * 1000) / 1000]),
    ),
    signals: {
      resultCount: n,
      uniqueDomains,
      domainDiversity: Math.round((uniqueDomains / n) * 100) / 100,
      domainConcentration: Math.round(domainConcentration * 100) / 100,
      homepageCount,
      articleCount,
      homepageRatio: Math.round((homepageCount / n) * 100) / 100,
      titleExactCount: titleExact.length,
      urlExactCount: urlExact.length,
      snippetExactCount: snippetExact.length,
      topThreeExactCount: topThreeExact.length,
      snippetCoverage: Math.round((snippetSamples / n) * 100) / 100,
      topDomains: [...Object.entries(hostCounts)]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 5)
        .map(([domain, count]) => ({ domain, count })),
    },
    note: hasExternalData
      ? "Estimated SEO competition includes real backlink/authority data supplied by a provider."
      : "Estimated from SERP composition only. Backlink and domain-authority data were unavailable, so those factors were not invented.",
    methodology: SEO_METHODOLOGY,
  };
}

export const SEO_METHODOLOGY =
  "Estimated SEO competition (0-100), not a Google metric. Weights: backlink strength 30%, domain/page authority 25%, content relevance 20%, SERP competition 15%, exact keyword targeting 10%. Factors without real provider data are excluded and the remaining weights are re-normalised; confidence reports how much data was available.";

// Reads the newest persisted internal difficulty analysis from KeywordMetric
// rows. Older rows without the richer raw payload still return a usable score.
export function summarizeSeoDifficulty(metricRows) {
  const rows = (Array.isArray(metricRows) ? metricRows : [])
    .filter((row) => row && row.metricKind === "difficulty_score" && row.value !== null && row.value !== undefined)
    .sort((a, b) => new Date(b.capturedAt) - new Date(a.capturedAt));
  const latest = rows[0];
  if (!latest) return null;
  const raw = latest.raw && typeof latest.raw === "object" ? latest.raw : {};
  const score = Number(latest.value);
  const band = classifySeoDifficulty(score);
  return {
    score: Number.isFinite(score) ? score : null,
    label: raw.label || band.label,
    labelKey: raw.labelKey || band.key,
    confidence: latest.confidence || raw.confidence || (raw.state === "full" ? "medium" : "low"),
    state: raw.state || "limited",
    factors: raw.factors || null,
    factorDetails: raw.factorDetails || null,
    signals: raw.signals || null,
    missing: Array.isArray(raw.missing) ? raw.missing : [],
    note: raw.note || null,
    methodology: raw.methodology || SEO_METHODOLOGY,
    thirdPartyDifficulty: raw.thirdPartyDifficulty || null,
    capturedAt: latest.capturedAt,
  };
}
