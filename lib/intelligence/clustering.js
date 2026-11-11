import Fuse from "fuse.js";
import { classifyIntent } from "./intent";
import { normalizeTerm } from "../keywords";

// Keyword clustering modes: exact, phrase (fuzzy head-term matching),
// topic (dominant shared token), intent (classified category).

const CLUSTER_STOPWORDS = new Set([
  "buy", "best", "cheap", "cheapest", "top", "free", "how", "what", "why", "when",
  "where", "who", "which", "vs", "versus", "for", "with", "without", "near", "me",
  "online", "guide", "review", "reviews", "price", "prices", "and", "or", "the",
  "a", "an", "to", "of", "in", "on", "is", "are", "my", "your", "2025", "2026",
]);

class UnionFind {
  constructor(size) {
    this.parent = Array.from({ length: size }, (_, index) => index);
  }
  find(x) {
    while (this.parent[x] !== x) {
      this.parent[x] = this.parent[this.parent[x]];
      x = this.parent[x];
    }
    return x;
  }
  union(a, b) {
    const rootA = this.find(a);
    const rootB = this.find(b);
    if (rootA !== rootB) this.parent[rootB] = rootA;
  }
}

function groupsFromUnionFind(terms, areRelated) {
  const uf = new UnionFind(terms.length);
  for (let i = 0; i < terms.length; i += 1) {
    for (let j = i + 1; j < terms.length; j += 1) {
      if (areRelated(i, j)) uf.union(i, j);
    }
  }
  const clusters = new Map();
  for (let i = 0; i < terms.length; i += 1) {
    const root = uf.find(i);
    if (!clusters.has(root)) clusters.set(root, []);
    clusters.get(root).push(terms[i]);
  }
  return [...clusters.values()];
}

function stemToken(token) {
  if (token.length > 3 && token.endsWith("es")) return token.slice(0, -2);
  if (token.length > 3 && token.endsWith("s")) return token.slice(0, -1);
  return token;
}

function contentTokens(term) {
  return String(term || "")
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token && !CLUSTER_STOPWORDS.has(token))
    .map(stemToken);
}

export function clusterExact(terms) {
  const groups = new Map();
  for (const term of terms) {
    const key = normalizeTerm(term);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(term);
  }
  return [...groups.entries()].map(([key, group]) => ({ label: key, terms: [...new Set(group)] }));
}

export function clusterPhrase(terms, { fuzzyThreshold = 0.25 } = {}) {
  const heads = terms.map((term) => {
    const tokens = contentTokens(term);
    return tokens.length > 0 ? tokens.join(" ") : normalizeTerm(term);
  });
  const fuse = new Fuse(heads.map((head, index) => ({ index, head })), { keys: ["head"], threshold: fuzzyThreshold });
  const related = (i, j) => {
    if (heads[i] === heads[j]) return true;
    const tokensI = new Set(heads[i].split(" "));
    const tokensJ = new Set(heads[j].split(" "));
    const overlap = [...tokensI].filter((token) => tokensJ.has(token)).length;
    const jaccard = overlap / (tokensI.size + tokensJ.size - overlap);
    if (jaccard >= 0.6) return true;
    // Strict typo-level matching: Fuse.js similarity plus shared stemmed tokens,
    // so unrelated topics (e.g. "laptop price" vs "running shoes") never chain together.
    if (overlap < Math.ceil(Math.min(tokensI.size, tokensJ.size) / 2)) return false;
    const forward = fuse.search(heads[j]).some((match) => match.item.index === i);
    if (forward) return true;
    const reverse = fuse.search(heads[i]).some((match) => match.item.index === j);
    return reverse;
  };
  return groupsFromUnionFind(terms, related).map((groupTerms) => ({
    label: normalizeTerm(groupTerms[0]),
    terms: [...new Set(groupTerms.map((term) => normalizeTerm(term)))],
  }));
}

export function clusterTopic(terms) {
  const frequency = new Map();
  for (const term of terms) {
    for (const token of new Set(contentTokens(term))) {
      frequency.set(token, (frequency.get(token) || 0) + 1);
    }
  }
  const dominant = (term) => {
    const tokens = new Set(contentTokens(term));
    let best = null;
    let bestCount = -1;
    for (const token of tokens) {
      const count = frequency.get(token) || 0;
      if (count > bestCount || (count === bestCount && best && token < best)) {
        best = token;
        bestCount = count;
      }
    }
    return best;
  };
  const groups = new Map();
  for (const term of terms) {
    const topic = dominant(term) || "other";
    if (!groups.has(topic)) groups.set(topic, []);
    groups.get(topic).push(normalizeTerm(term));
  }
  return [...groups.entries()]
    .map(([topic, group]) => ({ label: topic, terms: [...new Set(group)] }))
    .sort((a, b) => b.terms.length - a.terms.length);
}

export function clusterIntent(terms) {
  const groups = new Map();
  for (const term of terms) {
    const intent = classifyIntent(term);
    const label = intent.label;
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(normalizeTerm(term));
  }
  return [...groups.entries()]
    .map(([intent, group]) => ({ label: intent, terms: [...new Set(group)] }))
    .sort((a, b) => b.terms.length - a.terms.length);
}

export function clusterKeywords(terms, mode = "phrase") {
  const clean = [...new Set(terms.map((term) => normalizeTerm(term)).filter((term) => term.length >= 2))];
  switch (mode) {
    case "exact":
      return clusterExact(clean);
    case "topic":
      return clusterTopic(clean);
    case "intent":
      return clusterIntent(clean);
    case "phrase":
    default:
      return clusterPhrase(clean);
  }
}
