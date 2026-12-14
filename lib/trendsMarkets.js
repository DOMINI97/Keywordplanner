// Markets supported by the Google Trends module. Kept separate from
// lib/markets.js because Google Ads geo targets are a stricter, smaller set;
// extending the Ads list would change existing metrics behaviour.
export const TRENDS_MARKETS = [
  { code: "US", label: "United States" },
  { code: "GB", label: "United Kingdom" },
  { code: "PK", label: "Pakistan" },
  { code: "CA", label: "Canada" },
  { code: "AU", label: "Australia" },
  { code: "IN", label: "India" },
  { code: "DE", label: "Germany" },
  { code: "FR", label: "France" },
  { code: "AE", label: "United Arab Emirates" },
  { code: "SA", label: "Saudi Arabia" },
  { code: "BR", label: "Brazil" },
  { code: "ES", label: "Spain" },
  { code: "IT", label: "Italy" },
  { code: "NL", label: "Netherlands" },
  { code: "SE", label: "Sweden" },
  { code: "JP", label: "Japan" },
  { code: "KR", label: "South Korea" },
  { code: "MX", label: "Mexico" },
  { code: "NG", label: "Nigeria" },
  { code: "ZA", label: "South Africa" },
];

export const TRENDS_TIMEFRAMES = [
  { value: "now 7-d", label: "Past 7 days" },
  { value: "today 1-m", label: "Past 30 days" },
  { value: "today 3-m", label: "Past 90 days" },
  { value: "today 12-m", label: "Past 12 months" },
  { value: "today 5-y", label: "Past 5 years" },
  { value: "all", label: "All available" },
];

const LANGUAGE_TO_HL = {
  en: "en-US",
  ur: "ur-PK",
  hi: "hi-IN",
  ar: "ar",
  es: "es-ES",
  fr: "fr-FR",
  de: "de-DE",
  pt: "pt-PT",
};

export function isTrendsMarket(code) {
  return TRENDS_MARKETS.some((market) => market.code === String(code || "").toUpperCase());
}

export function trendsLanguage(code) {
  return LANGUAGE_TO_HL[code] || "en-US";
}

export function isTrendsTimeframe(value) {
  return TRENDS_TIMEFRAMES.some((timeframe) => timeframe.value === value);
}
