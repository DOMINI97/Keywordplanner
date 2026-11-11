// Transparent, rules-based search-intent classification.
// Every match is reported so users can see why a keyword was classified.

export const INTENT_LABELS = {
  informational: "Informational",
  navigational: "Navigational",
  commercial: "Commercial investigation",
  transactional: "Transactional",
  unclassified: "No intent signals",
};

// Priority order when signals from multiple categories tie.
export const INTENT_PRIORITY = ["navigational", "transactional", "commercial", "informational"];

export const INTENT_RULES = {
  navigational: [
    "login",
    "log in",
    "sign in",
    "sign up",
    "official site",
    "official website",
    "customer portal",
    "my account",
    "dashboard",
    "download app",
    "apk",
  ],
  transactional: [
    "buy", "purchase", "price", "for sale", "coupon", "discount", "deal", "deals",
    "order online", "subscribe", "book", "booking", "hire", "rent", "shop",
    "free trial", "free download", "near me", "delivery", "shipping", "in stock",
  ],
  commercial: [
    "best", "top 10", "top 5", "review", "reviews", "reviewed", "vs", "versus",
    "comparison", "compare", "alternative", "alternatives", "worth it",
    "which is better", "pros and cons", "ranked", "ranking", "brands", "rated",
  ],
  informational: [
    "how to", "how do", "how does", "what is", "what are", "why", "when", "where",
    "who", "guide", "tutorial", "meaning", "definition", "examples", "tips",
    "ideas", "learn", "history", "facts", "explained", "difference between",
  ],
};

const CATEGORY_SCORES = { navigational: 1.2, transactional: 1, commercial: 1, informational: 1 };

export function tokenize(term) {
  return String(term || "").toLowerCase().replace(/[^a-z0-9\s.]/g, " ").split(/\s+/).filter(Boolean);
}

export function classifyIntent(term) {
  const normalized = String(term || "").toLowerCase();
  const tokens = tokenize(term);
  const signals = [];

  for (const [category, rules] of Object.entries(INTENT_RULES)) {
    for (const rule of rules) {
      const pattern = rule.includes(" ") ? normalized.includes(` ${rule} `) || normalized.startsWith(`${rule} `) || normalized.endsWith(` ${rule}`) || normalized.includes(rule) : tokens.includes(rule);
      if (pattern) {
        signals.push({ category, rule });
      }
    }
  }
  // Single-token terms ending in a TLD pattern look navigational (e.g. "keywordlab.com").
  if (tokens.length === 1 && tokens[0].includes(".") && !tokens[0].startsWith(".")) {
    signals.push({ category: "navigational", rule: "domain-like term" });
  }

  if (signals.length === 0) {
    return { label: "unclassified", confidence: "none", matchedRules: [] };
  }

  const scoreByCategory = {};
  for (const signal of signals) {
    scoreByCategory[signal.category] = (scoreByCategory[signal.category] || 0) + CATEGORY_SCORES[signal.category];
  }
  const ranked = INTENT_PRIORITY.filter((category) => scoreByCategory[category]).sort(
    (a, b) => scoreByCategory[b] - scoreByCategory[a],
  );
  const label = ranked[0];
  const distinctRules = new Set(signals.filter((signal) => signal.category === label).map((signal) => signal.rule)).size;
  const confidence = distinctRules >= 2 ? "high" : "medium";
  return { label, confidence, matchedRules: signals.filter((signal) => signal.category === label).map((signal) => signal.rule) };
}
