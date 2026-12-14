import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { prisma } from "./db";
import {
  SESSION_COOKIE,
  createSessionToken,
  verifySessionToken,
  sessionCookieOptions,
} from "./authToken";
import { claimGuestKeywords } from "./guest";

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 200;

export function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

export function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(email));
}

export function validateCredentials({ email, password }) {
  const cleanEmail = normalizeEmail(email);
  if (!isValidEmail(cleanEmail)) {
    return { error: "Enter a valid email address." };
  }
  const secret = String(password || "");
  if (secret.length < MIN_PASSWORD_LENGTH) {
    return { error: `Passwords must be at least ${MIN_PASSWORD_LENGTH} characters.` };
  }
  if (secret.length > MAX_PASSWORD_LENGTH) {
    return { error: `Passwords must be at most ${MAX_PASSWORD_LENGTH} characters.` };
  }
  return { email: cleanEmail, password: secret };
}

// scrypt with a random per-user salt, stored as scrypt$salt$hash.
export function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(String(password), salt, 64).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password, stored) {
  const [scheme, salt, hash] = String(stored || "").split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  try {
    const expected = Buffer.from(hash, "hex");
    const actual = scryptSync(String(password), salt, expected.length);
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

// A real scrypt hash used only to burn the same time when an email does not
// exist, so login response time cannot reveal whether an account is registered.
const TIMING_DUMMY_HASH = hashPassword("keywordlab-timing-equalizer");

// Legacy rows created before accounts existed have userId = null and no guest
// marker. The first account to register adopts them, so existing research is
// never lost and is never silently shared with later accounts or with guests.
async function adoptOwnerlessData(userId) {
  const hasOwnerless = await prisma.keyword.count({ where: { userId: null, guestIpHash: null } });
  if (hasOwnerless === 0) return;
  await prisma.$transaction([
    prisma.keyword.updateMany({ where: { userId: null, guestIpHash: null }, data: { userId } }),
    prisma.project.updateMany({ where: { userId: null }, data: { userId } }),
    prisma.keywordCollection.updateMany({ where: { userId: null }, data: { userId } }),
    prisma.keywordResearchJob.updateMany({ where: { userId: null }, data: { userId } }),
  ]);
}

export async function registerUser({ email, password, name = null, guestIpHashValue = null }) {
  const validation = validateCredentials({ email, password });
  if (validation.error) throw new Error(validation.error);

  const existing = await prisma.user.findUnique({ where: { email: validation.email } });
  // Deliberately generic: do not confirm whether an email is already registered.
  if (existing) throw new Error("Could not create that account. If you already have one, sign in instead.");

  const userCount = await prisma.user.count();
  const user = await prisma.user.create({
    data: {
      email: validation.email,
      name: String(name || "").trim() || null,
      passwordHash: hashPassword(validation.password),
    },
  });
  if (userCount === 0) {
    await adoptOwnerlessData(user.id);
  }
  if (guestIpHashValue) {
    await claimGuestKeywords({ userId: user.id, guestIpHashValue });
  }
  return { id: user.id, email: user.email, name: user.name, sessionVersion: user.sessionVersion };
}

export async function authenticateUser({ email, password }) {
  const cleanEmail = normalizeEmail(email);
  const user = await prisma.user.findUnique({ where: { email: cleanEmail } });
  if (!user?.passwordHash) {
    // Equalize timing with the real verification path.
    verifyPassword(password, TIMING_DUMMY_HASH);
    return null;
  }
  if (!verifyPassword(password, user.passwordHash)) {
    return null;
  }
  return { id: user.id, email: user.email, name: user.name, sessionVersion: user.sessionVersion };
}

export async function establishSession(user) {
  const token = await createSessionToken({
    userId: user.id,
    email: user.email,
    sessionVersion: user.sessionVersion || 0,
  });
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, sessionCookieOptions());
}

export async function endSession() {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, "", { ...sessionCookieOptions(), maxAge: 0 });
}

// Returns the signed-in user or null. Always verified against the signature
// and the database, so a forged or stale cookie cannot grant access.
export async function getSessionUser() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = await verifySessionToken(token);
  if (!session) return null;
  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { id: true, email: true, name: true, sessionVersion: true },
  });
  if (!user) return null;
  // Reject tokens minted before a version bump (e.g. forced sign-out).
  if ((user.sessionVersion || 0) !== session.sessionVersion) return null;
  return { id: user.id, email: user.email, name: user.name };
}

export function unauthorized() {
  return { error: "Sign in to continue." };
}
