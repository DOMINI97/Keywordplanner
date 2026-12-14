import { prisma } from "./db";
import { isKnownMarket, MARKETS } from "./markets";
import { normalizeTerm, findKeywordRecord, upsertKeywordRecord } from "./keywords";
import { labelSerpSource } from "./sources";
import {
  gscCredentials,
  fetchKeywordQueries,
  fetchQueryPositionHistory,
} from "./providers/googleSearchConsole";
import {
  serpExternalCredentials,
  fetchExternalSerp,
  describeSerpExternalError,
} from "./providers/serpExternal";

export const MAX_IMPORT_ROWS = 50;
export const LOOKUP_MIN_INTERVAL_HOURS = 6;
export const TOP_ANALYSIS_RANKS = 3;

const URL_PATTERN = /https?:\/\/[^\s|,;]+/i;

function hostnameOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return "";
  }
}

// Parses free-form pasted SERP lines. Supported shapes:
//   "https://example.com/a"
//   "1. https://example.com/a | Best Title"
//   "2) https://example.com/a - Some Title"
// Returns { rows, invalid } where rows are { position, url, title }.
export function parseUserSerpInput(text, { maxRows = MAX_IMPORT_ROWS } = {}) {
  const lines = String(text || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const rows = [];
  const invalid = [];
  for (const line of lines) {
    const match = line.match(URL_PATTERN);
    if (!match) {
      invalid.push(line);
      continue;
    }
    const url = match[0].replace(/[)\].,]+$/, "");
    let position = null;
    const prefix = line.slice(0, match.index).trim();
    const prefixMatch = prefix.match(/^(\d{1,3})(?:[.)])?$/);
    if (prefixMatch) {
      position = Number(prefixMatch[1]);
    }
    const after = line.slice(match.index + match[0].length).trim();
    const title = after.replace(/^[-–—|,.:]+\s*/, "").trim() || null;
    if (rows.length >= maxRows) {
      invalid.push(line);
      continue;
    }
    rows.push({ position, url, title });
  }
  return { rows, invalid };
}

export function validateImportRows(rows) {
  const valid = [];
  for (const row of rows) {
    const url = String(row?.url || "").trim();
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") continue;
    } catch {
      continue;
    }
    const position = Number(row?.position);
    valid.push({
      url,
      title: String(row?.title || "").trim() || url,
      position: Number.isFinite(position) && position >= 1 && position <= 100 ? Math.round(position) : null,
      snippet: null,
    });
  }
  return valid.slice(0, MAX_IMPORT_ROWS);
}

async function upsertKeyword({ term, country, language, userId }) {
  const clean = normalizeTerm(term);
  if (clean.length < 2 || clean.length > 120) {
    throw new Error("Enter a keyword between 2 and 120 characters.");
  }
  if (!isKnownMarket(country)) {
    throw new Error("Choose a supported market.");
  }
  return upsertKeywordRecord({ term: clean, country, language, userId });
}

async function findKeyword({ term, country, language, userId }) {
  const clean = normalizeTerm(term);
  if (!clean) {
    throw new Error("Provide a keyword.");
  }
  if (!isKnownMarket(country)) {
    throw new Error("Choose a supported market.");
  }
  const keyword = await findKeywordRecord({ term: clean, country, language, userId });
  if (!keyword) {
    throw new Error("No stored keywords match. Check the spelling and market.");
  }
  return keyword;
}

async function logUsage(provider, endpoint, status, cached = false) {
  await prisma.apiUsage.create({ data: { provider, endpoint, status, cached } });
}

// Stores one snapshot of SERP rows for a keyword. Each call creates a new
// snapshot (distinct capturedAt), preserving history for change tracking.
export async function storeSerpSnapshot({ keywordId, rows, source, capturedAt = new Date() }) {
  const data = rows.map((row) => ({
    keywordId,
    rank: row.position,
    url: row.url,
    title: row.title,
    snippet: row.snippet,
    source,
    capturedAt,
  }));
  if (data.length === 0) return [];
  await prisma.serpResult.createMany({ data });
  return data;
}

export async function importSerp({ term, country, language = "en", text, rows: inputRows, userId }) {
  let parsed;
  if (Array.isArray(inputRows)) {
    parsed = { rows: inputRows.map((row) => ({ position: row.position ?? null, url: row.url, title: row.title ?? null })), invalid: [] };
  } else {
    parsed = parseUserSerpInput(text);
  }
  const rows = validateImportRows(parsed.rows);
  if (rows.length === 0) {
    throw new Error("No valid URLs found. Paste one ranking URL per line, optionally with position and title.");
  }
  const keyword = await upsertKeyword({ term, country, language, userId });
  const capturedAt = new Date();
  await storeSerpSnapshot({ keywordId: keyword.id, rows, source: "user_supplied", capturedAt });
  return {
    keyword: { id: keyword.id, term: keyword.term, country: keyword.country, language: keyword.language },
    stored: rows.length,
    skipped: parsed.invalid.length,
    capturedAt: capturedAt.toISOString(),
    sourceLabel: labelSerpSource("user_supplied"),
  };
}

// Returns every snapshot for a keyword, newest first. Snapshots older than the
// newest one are labelled historical.
export async function getSnapshotGroups({ keywordId }) {
  const results = await prisma.serpResult.findMany({
    where: { keywordId },
    orderBy: [{ capturedAt: "desc" }, { rank: "asc" }],
    take: 500,
  });
  const groups = new Map();
  for (const result of results) {
    const key = result.capturedAt.toISOString();
    if (!groups.has(key)) {
      groups.set(key, { capturedAt: key, source: result.source, sourceLabel: labelSerpSource(result.source), historical: false, results: [] });
    }
    groups.get(key).results.push({
      rank: result.rank,
      url: result.url,
      domain: hostnameOf(result.url),
      title: result.title,
      snippet: result.snippet,
    });
  }
  const snapshots = [...groups.values()];
  snapshots.forEach((snapshot, index) => {
    if (index > 0) snapshot.historical = true;
  });
  return snapshots;
}

// Diffs two snapshots keyed by URL: added, removed, and moved rankings.
export function computeSerpChanges(previousRows, nextRows) {
  const previous = new Map(previousRows.map((row) => [row.url, row]));
  const next = new Map(nextRows.map((row) => [row.url, row]));
  const added = [];
  const removed = [];
  const moved = [];
  for (const [url, row] of next) {
    if (!previous.has(url)) {
      added.push({ url, domain: hostnameOf(url), title: row.title, rank: row.rank });
      continue;
    }
    const before = previous.get(url).rank;
    if (before !== row.rank) {
      moved.push({ url, domain: hostnameOf(url), title: row.title, from: before, to: row.rank });
    }
  }
  for (const [url, row] of previous) {
    if (!next.has(url)) {
      removed.push({ url, domain: hostnameOf(url), title: row.title, rank: row.rank });
    }
  }
  moved.sort((a, b) => Math.abs(b.to - b.from) - Math.abs(a.to - a.from));
  return { added, removed, moved, summary: { added: added.length, removed: removed.length, moved: moved.length } };
}

export async function getSerpHistory({ term, country, language, userId }) {
  const keyword = await findKeyword({ term, country, language, userId });
  const snapshots = await getSnapshotGroups({ keywordId: keyword.id });
  let changes = null;
  if (snapshots.length >= 2) {
    changes = {
      ...computeSerpChanges(snapshots[1].results, snapshots[0].results),
      from: snapshots[1].capturedAt,
      to: snapshots[0].capturedAt,
    };
  }
  return {
    keyword: { term: keyword.term, country: keyword.country, language: keyword.language },
    snapshotCount: snapshots.length,
    snapshots,
    changes,
    notice: "Newest snapshot is current; earlier snapshots are historical cached data. Each import or live lookup creates a new snapshot.",
  };
}

// Runs a live full-SERP lookup through the optional external provider.
// Without a configured provider this reports honestly instead of scraping.
export async function runSerpLookup({ term, country, language = "en", force = false, userId }) {
  const clean = normalizeTerm(term);
  const external = serpExternalCredentials();
  if (!external.configured) {
    return {
      configured: false,
      provider: "external_provider",
      results: [],
      notice: "No external SERP provider is configured. Set DATAFORSEO_LOGIN/DATAFORSEO_PASSWORD (or DATAFORSEO_API_KEY), or SERP_EXTERNAL_ENDPOINT and SERP_EXTERNAL_API_KEY, to enable live lookups, or import ranking URLs on this page. KeywordLab never scrapes Google search results directly.",
    };
  }
  const keyword = await upsertKeyword({ term: clean, country, language, userId });

  if (!force) {
    const latest = await prisma.serpResult.findFirst({
      where: { keywordId: keyword.id, source: { in: ["external_provider", "dataforseo"] } },
      orderBy: { capturedAt: "desc" },
    });
    if (latest) {
      const ageHours = (Date.now() - latest.capturedAt.getTime()) / 3_600_000;
      if (ageHours < LOOKUP_MIN_INTERVAL_HOURS) {
        const snapshots = await getSnapshotGroups({ keywordId: keyword.id });
        return {
          configured: true,
          provider: latest.source,
          cached: true,
          results: snapshots[0].results,
          capturedAt: snapshots[0].capturedAt,
          sourceLabel: labelSerpSource(latest.source),
          notice: `Returned historical cached data from ${snapshots[0].capturedAt} (lookups are spaced at least ${LOOKUP_MIN_INTERVAL_HOURS}h apart). Use force=true for a fresh paid lookup.`,
        };
      }
    }
  }

  const response = await fetchExternalSerp({ term: keyword.term, country: keyword.country, language: keyword.language });
  await logUsage("external_serp", "lookup", response.ok ? response.status : 0, false);
  const source = response.provider === "dataforseo" ? "dataforseo" : "external_provider";
  if (!response.ok) {
    const reason = describeSerpExternalError(response.error);
    return {
      configured: true,
      provider: source,
      results: [],
      error: response.error,
      reason,
      notice: `Live SERP lookup failed: ${reason}. Historical cached data (if any) is still available.`,
    };
  }
  const capturedAt = new Date();
  const rows = response.results.map((row, index) => ({
    position: row.position ?? index + 1,
    url: row.url,
    title: row.title,
    snippet: row.snippet,
  }));
  await storeSerpSnapshot({ keywordId: keyword.id, rows, source, capturedAt });
  return {
    configured: true,
    provider: source,
    cached: false,
    results: rows.map((row) => ({ rank: row.position, url: row.url, domain: hostnameOf(row.url), title: row.title, snippet: row.snippet })),
    capturedAt: capturedAt.toISOString(),
    sourceLabel: labelSerpSource(source),
  };
}

// Internal top-ranking page analysis for the newest snapshot.
export function analyzeTopPageRows(rows, term, { topRanks = TOP_ANALYSIS_RANKS } = {}) {
  const clean = normalizeTerm(term);
  const tokens = new Set(clean.split(/\s+/).filter(Boolean));
  return rows
    .filter((row) => row.rank <= topRanks)
    .sort((a, b) => a.rank - b.rank)
    .map((row) => {
      const title = String(row.title || "");
      const titleTokens = new Set(normalizeTerm(title).split(/\s+/).filter(Boolean));
      const urlTokens = new Set(normalizeTerm(row.url.replace(/[^\p{L}\p{N}]+/gu, " ")).split(/\s+/).filter(Boolean));
      let titleCoverage = 0;
      for (const token of tokens) {
        if (titleTokens.has(token)) titleCoverage += 1;
      }
      let urlCoverage = 0;
      for (const token of tokens) {
        if (urlTokens.has(token)) urlCoverage += 1;
      }
      return {
        rank: row.rank,
        url: row.url,
        domain: hostnameOf(row.url),
        title,
        titleLength: title.length,
        keywordInTitle: titleCoverage === tokens.size,
        titleTokenCoverage: tokens.size > 0 ? titleCoverage / tokens.size : 0,
        keywordInUrl: urlCoverage === tokens.size,
        urlTokenCoverage: tokens.size > 0 ? urlCoverage / tokens.size : 0,
      };
    });
}

export async function analyzeTopPages({ term, country, language, userId }) {
  const keyword = await findKeyword({ term, country, language, userId });
  const snapshots = await getSnapshotGroups({ keywordId: keyword.id });
  if (snapshots.length === 0) {
    return { analyzed: false, notice: "No SERP data stored for this keyword yet. Import ranking URLs or run a live lookup first." };
  }
  const analysis = analyzeTopPageRows(snapshots[0].results, keyword.term);
  return {
    analyzed: true,
    term: keyword.term,
    source: snapshots[0].source,
    sourceLabel: snapshots[0].sourceLabel,
    capturedAt: snapshots[0].capturedAt,
    pages: analysis,
    notice: "Analysis is internal: it checks keyword coverage in titles and URLs of the top-ranking pages from the newest snapshot.",
  };
}

// Domain comparison across every stored SERP snapshot.
export async function aggregateDomains({ limit = 50, userId } = {}) {
  const rows = await prisma.serpResult.findMany({
    where: userId ? { keyword: { userId } } : {},
    orderBy: { capturedAt: "desc" },
    take: 2000,
    include: { keyword: { select: { term: true } } },
  });
  const domains = new Map();
  for (const row of rows) {
    const domain = hostnameOf(row.url);
    if (!domain) continue;
    if (!domains.has(domain)) {
      domains.set(domain, { domain, appearances: 0, positions: [], terms: new Set() });
    }
    const entry = domains.get(domain);
    entry.appearances += 1;
    entry.positions.push(row.rank);
    entry.terms.add(row.keyword.term);
  }
  return [...domains.values()]
    .map((entry) => ({
      domain: entry.domain,
      appearances: entry.appearances,
      avgRank: entry.positions.reduce((sum, rank) => sum + rank, 0) / entry.positions.length,
      bestRank: Math.min(...entry.positions),
      keywordCount: entry.terms.size,
      keywords: [...entry.terms].slice(0, 10),
    }))
    .sort((a, b) => b.appearances - a.appearances || a.avgRank - b.avgRank)
    .slice(0, limit);
}

export function serpProviderStatus(env = process.env) {
  const external = serpExternalCredentials(env);
  const gsc = gscCredentials(env);
  const serpSource = external.provider === "dataforseo" ? "dataforseo" : "external_provider";
  return {
    markets: MARKETS.map((market) => market.code),
    externalProvider: {
      configured: external.configured,
      provider: external.provider,
      missing: external.missing,
      label: labelSerpSource(serpSource),
    },
    dataForSeo: {
      configured: external.provider === "dataforseo",
      missing: ["DATAFORSEO_LOGIN", "DATAFORSEO_PASSWORD", "DATAFORSEO_API_KEY"],
      note: "When set, DataForSEO supplies live Google organic SERPs, keyword volume/CPC and keyword difficulty.",
    },
    googleSearchConsole: {
      configured: gsc.configured,
      missing: gsc.missing,
      label: labelSerpSource("gsc"),
    },
    import: { configured: true, label: labelSerpSource("user_supplied") },
    notice: "KeywordLab never scrapes Google search results and does not bypass any search engine protections. Live full-SERP data requires an external provider you authorize; Search Console data covers only properties you verify; imported rows are always labelled.",
  };
}

// Competitor keyword discovery via Search Console (authorized property only).
// Stores verified GSC metrics so the intelligence engine can use them.
export async function gscKeywordDiscovery({ rowLimit = 50, userId } = {}) {
  const status = serpProviderStatus();
  if (!status.googleSearchConsole.configured) {
    return {
      configured: false,
      rows: [],
      missing: status.googleSearchConsole.missing,
      notice: "Google Search Console is not configured. Set GSC_CLIENT_ID, GSC_CLIENT_SECRET, GSC_REFRESH_TOKEN and GSC_SITE_URL. Discovery only works for properties you verify with Google.",
    };
  }
  const response = await fetchKeywordQueries({ rowLimit });
  await logUsage("gsc", "searchAnalytics/queries", response.ok ? response.status : 0, false);
  if (!response.ok) {
    return { configured: true, rows: [], error: response.error, notice: `Search Console request failed: ${response.error}` };
  }
  const stored = [];
  for (const row of response.rows.slice(0, rowLimit)) {
    const term = normalizeTerm(row.query);
    if (term.length < 2) continue;
    const keyword = await upsertKeywordRecord({ term, language: "en", country: "US", userId });
    // Append-only: every discovery run records a new capture instead of
    // rewriting earlier Search Console metrics.
    const metricData = [
      { keywordId: keyword.id, metricKind: "gsc_impressions", source: "verified", value: row.impressions },
      { keywordId: keyword.id, metricKind: "gsc_clicks", source: "verified", value: row.clicks },
      { keywordId: keyword.id, metricKind: "gsc_position", source: "verified", value: row.position },
      { keywordId: keyword.id, metricKind: "gsc_ctr", source: "verified", value: row.ctr },
    ].filter((metric) => metric.value !== null);
    if (metricData.length > 0) {
      await prisma.keywordMetric.createMany({ data: metricData });
    }
    stored.push({ term: keyword.term, impressions: row.impressions, clicks: row.clicks, position: row.position, ctr: row.ctr });
  }
  return {
    configured: true,
    rows: stored,
    siteUrl: response.siteUrl,
    notice: "Queries come from Google Search Console for your authorized property (verified source). Metrics were stored so difficulty and opportunity models can use them.",
  };
}

// Position history for one keyword via Search Console, stored as KeywordTrend rows.
export async function gscPositionHistory({ term, country = "US", language = "en", userId }) {
  const status = serpProviderStatus();
  if (!status.googleSearchConsole.configured) {
    return {
      configured: false,
      series: [],
      missing: status.googleSearchConsole.missing,
      notice: "Google Search Console is not configured. Position history is only available for properties you verify with Google.",
    };
  }
  const keyword = await findKeyword({ term, country, language, userId });
  const response = await fetchQueryPositionHistory({ term: keyword.term });
  await logUsage("gsc", "searchAnalytics/position", response.ok ? response.status : 0, false);
  if (!response.ok) {
    return { configured: true, series: [], error: response.error, notice: `Search Console request failed: ${response.error}` };
  }
  for (const point of response.series) {
    const period = new Date(`${point.date}T00:00:00.000Z`);
    await prisma.keywordTrend.upsert({
      where: { keywordId_period_source: { keywordId: keyword.id, period, source: "gsc" } },
      update: { value: point.position },
      create: { keywordId: keyword.id, period, value: point.position, source: "gsc" },
    });
  }
  return {
    configured: true,
    term: keyword.term,
    series: response.series,
    notice: "Daily average positions from Search Console for your authorized property. Days without enough impressions are omitted by Google — missing days are honest gaps.",
  };
}
