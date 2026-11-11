import { prisma } from "./db";

// Generic Prisma-backed provider cache. Repeated external requests within the
// TTL are served from ProviderCache and logged as cached in ApiUsage.
export function buildCacheKey(provider, parts) {
  return `${provider}:${parts.map((part) => String(part ?? "").toLowerCase().trim()).join("|")}`;
}

export async function readCache(key, now = Date.now()) {
  const row = await prisma.providerCache.findUnique({ where: { key } });
  if (!row) return { hit: false };
  if (new Date(row.expiresAt).getTime() <= now) {
    await prisma.providerCache.delete({ where: { key } }).catch(() => null);
    return { hit: false };
  }
  return { hit: true, payload: row.payload, expiresAt: row.expiresAt };
}

export async function writeCache(key, provider, payload, ttlMs) {
  const expiresAt = new Date(Date.now() + ttlMs);
  await prisma.providerCache.upsert({
    where: { key },
    update: { payload, expiresAt, provider },
    create: { key, provider, payload, expiresAt },
  });
  return expiresAt;
}

export async function getOrFetchCache({ key, provider, ttlMs, fetcher, now = Date.now() }) {
  const cached = await readCache(key, now);
  if (cached.hit) {
    await prisma.apiUsage.create({ data: { provider, endpoint: key.slice(0, 250), status: 200, cached: true } });
    return { cached: true, payload: cached.payload, expiresAt: cached.expiresAt };
  }
  const result = await fetcher();
  if (result.ok) {
    const expiresAt = await writeCache(key, provider, result.payload, ttlMs);
    return { cached: false, payload: result.payload, expiresAt };
  }
  return { cached: false, payload: null, error: result.error };
}

export async function purgeExpiredCache(now = Date.now()) {
  const result = await prisma.providerCache.deleteMany({ where: { expiresAt: { lte: new Date(now) } } });
  return result.count;
}
