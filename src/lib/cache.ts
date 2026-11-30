import { createHash } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { getDb, isDatabaseConfigured } from "@/db/client";
import { discoverCache } from "@/db/schema";
import type { DiscoverFilters, DiscoverResponse, LibraryEntry } from "./types";

const MAX_MEMORY_CACHE_ENTRIES = 500;
export const DISCOVER_CACHE_VERSION = "v22";

export interface MemoryLruCache {
  get: <T>(key: string, now?: number) => T | null;
  set: (key: string, payload: unknown, expiresAtMs: number, now?: number) => void;
  delete: (key: string) => void;
  clear: () => void;
  size: () => number;
}

/**
 * Creates a bounded in-memory LRU cache that refreshes recency on reads and
 * respects exact per-entry expiration timestamps.
 */
export function createMemoryLruCache(
  maxEntries = MAX_MEMORY_CACHE_ENTRIES
): MemoryLruCache {
  const store = new Map<string, { payload: unknown; expiresAt: number }>();

  return {
    get<T>(key: string, now = Date.now()): T | null {
      const hit = store.get(key);
      if (!hit) return null;
      if (hit.expiresAt <= now) {
        store.delete(key);
        return null;
      }
      // Refresh recency for true LRU eviction ordering
      store.delete(key);
      store.set(key, hit);
      return hit.payload as T;
    },
    set(key: string, payload: unknown, expiresAtMs: number, now = Date.now()): void {
      if (expiresAtMs <= now) {
        store.delete(key);
        return;
      }
      if (store.has(key)) {
        store.delete(key);
      }
      store.set(key, { payload, expiresAt: expiresAtMs });
      while (store.size > maxEntries) {
        const lruKey = store.keys().next().value;
        if (lruKey === undefined) break;
        store.delete(lruKey);
      }
    },
    delete(key: string): void {
      store.delete(key);
    },
    clear(): void {
      store.clear();
    },
    size(): number {
      return store.size;
    },
  };
}

const memoryJsonCache = createMemoryLruCache(MAX_MEMORY_CACHE_ENTRIES);

export async function getCachedJson<T>(cacheKey: string): Promise<T | null> {
  const now = Date.now();
  const mem = memoryJsonCache.get<T>(cacheKey, now);
  if (mem !== null) {
    return mem;
  }

  if (!isDatabaseConfigured()) return null;

  try {
    const rows = await getDb()
      .select({
        payload: discoverCache.payload,
        expiresAt: discoverCache.expiresAt,
      })
      .from(discoverCache)
      .where(
        and(
          eq(discoverCache.cacheKey, cacheKey),
          gt(discoverCache.expiresAt, new Date(now))
        )
      )
      .limit(1);

    const row = rows[0];
    if (row?.payload) {
      const dbExpiryMs =
        row.expiresAt instanceof Date
          ? row.expiresAt.getTime()
          : new Date(row.expiresAt).getTime();
      if (Number.isFinite(dbExpiryMs) && dbExpiryMs > now) {
        memoryJsonCache.set(cacheKey, row.payload, dbExpiryMs);
        return row.payload as T;
      }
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
  memoryJsonCache.set(cacheKey, payload, expiresMs);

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
    v: DISCOVER_CACHE_VERSION,
    filters,
    library: canonicalLibraryList(library),
  });
  return `shelves:${DISCOVER_CACHE_VERSION}:${createHash("sha256").update(raw).digest("hex")}`;
}

export function computeDiscoverCacheKey(
  filters: DiscoverFilters,
  library: LibraryEntry[],
  sortBy = "recommended",
  page = 1,
  pageSize = 48,
  includeShelves = true
): string {
  const raw = JSON.stringify({
    v: DISCOVER_CACHE_VERSION,
    filters,
    library: canonicalLibraryList(library),
    sortBy,
    page,
    pageSize,
    includeShelves,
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
