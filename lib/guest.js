import { createHmac } from "node:crypto";
import { prisma } from "./db";
import { clientIp } from "./clientIp";

export { clientIp };

// Free guest trial: an unauthenticated visitor can save this many distinct
// keywords per IP. After that, only an account can save more.
export const GUEST_KEYWORD_LIMIT = 5;

// Store only a keyed hash of the address, never the raw IP. AUTH_SECRET is
// used when present so hashes are not trivially reversible; rotating it starts
// a fresh guest quota, which is acceptable for a trial.
export function guestIpHash(request) {
  const secret = process.env.AUTH_SECRET || "keywordlab-guest-quota";
  return createHmac("sha256", secret).update(clientIp(request)).digest("hex");
}

export function guestUsageFromCount(used) {
  const limit = GUEST_KEYWORD_LIMIT;
  const safeUsed = Math.max(0, Number(used) || 0);
  return {
    guest: true,
    used: safeUsed,
    limit,
    remaining: Math.max(0, limit - safeUsed),
    limited: safeUsed >= limit,
  };
}

export async function guestUsage(guestIpHashValue) {
  if (!guestIpHashValue) return null;
  const used = await prisma.keyword.count({ where: { userId: null, guestIpHash: guestIpHashValue } });
  return guestUsageFromCount(used);
}

export function guestLimitError(usage) {
  const error = new Error(
    `You have saved all ${GUEST_KEYWORD_LIMIT} free guest keywords. Create a free account to save more.`,
  );
  error.code = "guest_limit_reached";
  error.status = 403;
  error.guest = usage;
  return error;
}

// Called after sign-in/sign-up: guest keywords saved from this IP become the
// account's keywords. Where the account already has the same term, the account
// row wins and the guest duplicate is removed.
export async function claimGuestKeywords({ userId, guestIpHashValue }) {
  if (!userId || !guestIpHashValue) return { claimed: 0, merged: 0 };
  const guests = await prisma.keyword.findMany({
    where: { userId: null, guestIpHash: guestIpHashValue },
    select: { id: true, term: true, language: true, country: true },
  });
  let claimed = 0;
  let merged = 0;
  for (const guest of guests) {
    const existing = await prisma.keyword.findFirst({
      where: { userId, term: guest.term, language: guest.language, country: guest.country },
      select: { id: true },
    });
    if (existing) {
      await prisma.keyword.delete({ where: { id: guest.id } }).catch(() => {});
      merged += 1;
    } else {
      await prisma.keyword
        .update({ where: { id: guest.id }, data: { userId, guestIpHash: null } })
        .then(() => {
          claimed += 1;
        })
        .catch(() => {});
    }
  }
  return { claimed, merged };
}
