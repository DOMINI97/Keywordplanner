// Trusted client-address resolution.
//
// Forwarded headers (X-Forwarded-For, X-Real-IP, ...) are set by a proxy in
// front of the app, but a *client* can send them too. Trusting them blindly
// lets an anonymous visitor rotate the header to get a fresh guest quota on
// every request and to dodge IP-based rate limits.
//
// Secure default: ignore forwarded headers entirely unless the operator
// explicitly declares that the app runs behind a trusted proxy with
// TRUST_PROXY=true (Vercel, Cloudflare, nginx, ...). Direct clients then
// resolve to "local", which is correct for the single-machine deployment and
// fails closed (one shared bucket) if the flag is ever forgotten in production.
export function clientIp(request) {
  const headers = request?.headers;
  if (!headers) return "local";
  if (process.env.TRUST_PROXY !== "true") return "local";
  const forwarded = headers.get("x-forwarded-for") || "";
  const first = forwarded.split(",")[0].trim();
  return (
    first ||
    headers.get("x-real-ip") ||
    headers.get("cf-connecting-ip") ||
    headers.get("x-vercel-forwarded-for") ||
    "local"
  );
}
