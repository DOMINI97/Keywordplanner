export const MARKETS = [
  { code: "US", label: "United States" },
  { code: "GB", label: "United Kingdom" },
  { code: "PK", label: "Pakistan" },
  { code: "CA", label: "Canada" },
  { code: "AU", label: "Australia" },
];

export function isKnownMarket(code) {
  return MARKETS.some((market) => market.code === code);
}
