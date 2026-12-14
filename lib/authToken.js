// Stateless session tokens signed with HMAC-SHA256.
// This module is intentionally dependency-free and edge-safe so both the
// Node route handlers and the Edge middleware can verify the same cookie.
// Revocation is handled by clearing the cookie (tokens live 30 days).

const encoder = new TextEncoder();
const SESSION_COOKIE = "kl_session";
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function bytesToBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(value) {
  const normalized = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

// AUTH_SECRET is the intended value. APP_ACCESS_TOKEN is accepted as a
// fallback so existing single-user deployments keep working, and the final
// fallback only exists for local development/tests.
export function authSecret(env = process.env) {
  return env.AUTH_SECRET || env.APP_ACCESS_TOKEN || "keywordlab-local-development-secret";
}

export { SESSION_COOKIE };

async function hmacKey(secret) {
  return crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export async function createSessionToken({ userId, email, sessionVersion = 0 }, { secret = authSecret(), now = Date.now(), ttlMs = SESSION_TTL_MS } = {}) {
  const payload = { sub: userId, email, ver: Number(sessionVersion) || 0, iat: now, exp: now + ttlMs };
  const encoded = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  const key = await hmacKey(secret);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(encoded));
  return `${encoded}.${bytesToBase64Url(new Uint8Array(signature))}`;
}

export async function verifySessionToken(token, { secret = authSecret(), now = Date.now() } = {}) {
  const parts = String(token || "").split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [encoded, signature] = parts;
  try {
    const key = await hmacKey(secret);
    const valid = await crypto.subtle.verify("HMAC", key, base64UrlToBytes(signature), encoder.encode(encoded));
    if (!valid) return null;
    const payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(encoded)));
    if (!payload?.sub || typeof payload.sub !== "string") return null;
    if (!Number.isFinite(payload.exp) || payload.exp <= now) return null;
    return {
      userId: payload.sub,
      email: payload.email || null,
      expiresAt: payload.exp,
      // Tokens minted before session versioning have no `ver`; they map to 0.
      sessionVersion: Number.isFinite(payload.ver) ? payload.ver : 0,
    };
  } catch {
    return null;
  }
}

// Cookie attributes are defined once so login, register and logout agree.
export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  };
}
