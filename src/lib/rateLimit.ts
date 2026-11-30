import { createHash } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { getDb, isDatabaseConfigured } from "@/db/client";
import { discoverCache } from "@/db/schema";
import type { DiscoverFilters, DiscoverResponse, LibraryEntry } from "./types";

const WINDOW_MS = 10 * 60 * 1000;
const MAX_REQUESTS_PER_WINDOW = 150;
const MAX_IP_BUCKETS = 2000;
const MAX_MEMORY_CACHE_ENTRIES = 500;

const ipBuckets = new Map<string, number[]>();
const memoryJsonCache = new Map<
  string,
  { payload: unknown; expiresAt: number }
>();

export async function getCachedJson<T>(cacheKey: string): Promise<T | null> {
  const now = Date.now();
  const mem = memoryJsonCache.get(cacheKey);
  if (mem && mem.expiresAt > now) {
    return mem.payload as T;
  }

  if (!isDatabaseConfigured()) return null;

  try {
    const rows = await getDb()
      .select({ payload: discoverCache.payload })
      .from(discoverCache)
      .where(
        and(
          eq(discoverCache.cacheKey, cacheKey),
          gt(discoverCache.expiresAt, new Date())
        )
      )
      .limit(1);

    if (rows[0]?.payload) {
      memoryJsonCache.set(cacheKey, {
        payload: rows[0].payload,
        expiresAt: now + 24 * 3600 * 1000,
      });
      return rows[0].payload as T;
    }
  } catch {
    // Non-fatal cache miss
  }
  return null;
}

/**
 * Stores a cached payload in bounded in-memory LRU, and optionally persists it
 * into Neon `discover_cache` ONLY when `persistInDb` is true (to prevent untrusted
 * fuzzing inputs from bloating or poisoning the database).
 */
export async function setCachedJson<T>(
  cacheKey: string,
  payload: T,
  ttlHours = 24,
  persistInDb = true
): Promise<void> {
  const expiresMs = Date.now() + ttlHours * 3600 * 1000;
  memoryJsonCache.set(cacheKey, { payload, expiresAt: expiresMs });
  if (memoryJsonCache.size > MAX_MEMORY_CACHE_ENTRIES) {
    const firstKey = memoryJsonCache.keys().next().value;
    if (firstKey) memoryJsonCache.delete(firstKey);
  }

  if (!persistInDb || !isDatabaseConfigured()) return;

  try {
    await getDb()
      .insert(discoverCache)
      .values({
        cacheKey,
        payload: payload as unknown as DiscoverResponse,
        expiresAt: new Date(expiresMs),
      })
      .onConflictDoUpdate({
        target: discoverCache.cacheKey,
        set: {
          payload: payload as unknown as DiscoverResponse,
          expiresAt: new Date(expiresMs),
        },
      });
  } catch {
    // Non-fatal cache write failure
  }
}

export function checkIpRateLimit(
  ip: string,
  maxRequests = MAX_REQUESTS_PER_WINDOW
): {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
} {
  const now = Date.now();
  const key = (ip || "anonymous").slice(0, 96);
  const prev = (ipBuckets.get(key) ?? []).filter((ts) => now - ts < WINDOW_MS);

  if (prev.length >= maxRequests) {
    const oldest = prev[0] ?? now;
    return {
      allowed: false,
      remaining: 0,
      retryAfterSec: Math.max(1, Math.ceil((WINDOW_MS - (now - oldest)) / 1000)),
    };
  }

  prev.push(now);
  ipBuckets.set(key, prev);

  if (ipBuckets.size > MAX_IP_BUCKETS) {
    const firstBucket = ipBuckets.keys().next().value;
    if (firstBucket && firstBucket !== key) {
      ipBuckets.delete(firstBucket);
    }
  }

  return {
    allowed: true,
    remaining: maxRequests - prev.length,
    retryAfterSec: 0,
  };
}

function canonicalLibraryList(library: LibraryEntry[]): string[] {
  return [...library]
    .map((e) => `${e.canonicalGameId}:${e.status}`)
    .sort();
}

export function computeShelfCacheKey(
  filters: DiscoverFilters,
  library: LibraryEntry[]
): string {
  const raw = JSON.stringify({
    v: "v17",
    filters,
    library: canonicalLibraryList(library),
  });
  return `shelves:v17:${createHash("sha256").update(raw).digest("hex")}`;
}

export function computeDiscoverCacheKey(
  filters: DiscoverFilters,
  library: LibraryEntry[],
  sortBy = "recommended",
  page = 1,
  pageSize = 48
): string {
  const raw = JSON.stringify({
    v: "v17",
    filters,
    library: canonicalLibraryList(library),
    sortBy,
    page,
    pageSize,
  });
  return createHash("sha256").update(raw).digest("hex");
}

export async function getCachedDiscover(
  cacheKey: string
): Promise<DiscoverResponse | null> {
  return getCachedJson<DiscoverResponse>(cacheKey);
}

export async function setCachedDiscover(
  cacheKey: string,
  payload: DiscoverResponse,
  ttlHours = 24,
  persistInDb = true
): Promise<void> {
  return setCachedJson<DiscoverResponse>(cacheKey, payload, ttlHours, persistInDb);
}

function computePlanKey(prompt: string): string {
  const norm = prompt.trim().toLowerCase().replace(/\s+/g, " ");
  return `plan:${createHash("sha256").update(norm).digest("hex")}`;
}

export async function getCachedQueryPlan<T>(prompt: string): Promise<T | null> {
  return getCachedJson<T>(computePlanKey(prompt));
}

export async function setCachedQueryPlan<T>(
  prompt: string,
  plan: T,
  ttlHours = 168
): Promise<void> {
  return setCachedJson<T>(computePlanKey(prompt), plan, ttlHours, false);
}
