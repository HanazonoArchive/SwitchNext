import { sql } from "drizzle-orm";
import { getDb, isDatabaseConfigured } from "@/db/client";
import { discoverCache } from "@/db/schema";

const WINDOW_MS = 10 * 60 * 1000;
const WINDOW_SEC = Math.ceil(WINDOW_MS / 1000);
const MAX_REQUESTS_PER_WINDOW = 150;
const MAX_IP_BUCKETS = 2000;
const DEFAULT_TRANSLATE_DAILY_CAP = 2000;

const ipBuckets = new Map<string, number[]>();
const dailyMemoryCounters = new Map<string, { count: number; resetAtMs: number }>();

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
  backend: "redis" | "memory" | "postgres";
}

function getUpstashConfig(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!url || !token) return null;
  return { url: url.replace(/\/+$/, ""), token };
}

export function getTranslateDailyCap(): number {
  const raw = process.env.TRANSLATE_DAILY_CAP?.trim();
  if (!raw) return DEFAULT_TRANSLATE_DAILY_CAP;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return DEFAULT_TRANSLATE_DAILY_CAP;
  }
  return Math.trunc(parsed);
}

function secondsUntilUtcMidnight(now = new Date()): number {
  const nextMidnightMs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
    0,
    0,
    0
  );
  return Math.max(1, Math.ceil((nextMidnightMs - now.getTime()) / 1000));
}

async function incrementUpstashCounter(
  config: { url: string; token: string },
  key: string,
  ttlSeconds: number
): Promise<{ count: number; ttlSec: number }> {
  const headers = {
    Authorization: `Bearer ${config.token}`,
    "Content-Type": "application/json",
  };
  const res = await fetch(`${config.url}/pipeline`, {
    method: "POST",
    headers,
    body: JSON.stringify([
      ["INCR", key],
      ["TTL", key],
    ]),
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) {
    throw new Error(`Upstash REST status ${res.status}`);
  }
  const results = (await res.json()) as Array<{ result?: unknown; error?: string }>;
  const count = Number(results?.[0]?.result ?? 0);
  let ttlSec = Number(results?.[1]?.result ?? -1);

  if (!Number.isFinite(count) || count <= 0) {
    throw new Error("Invalid Upstash INCR response");
  }

  if (count === 1 || !Number.isFinite(ttlSec) || ttlSec < 0) {
    ttlSec = ttlSeconds;
    await fetch(`${config.url}/pipeline`, {
      method: "POST",
      headers,
      body: JSON.stringify([["EXPIRE", key, ttlSeconds]]),
      signal: AbortSignal.timeout(4000),
    }).catch(() => undefined);
  }

  return { count, ttlSec: Math.max(1, ttlSec) };
}

function checkMemoryIpRateLimit(
  ip: string,
  maxRequests = MAX_REQUESTS_PER_WINDOW
): RateLimitResult {
  const now = Date.now();
  const key = (ip || "anonymous").slice(0, 96);
  const prev = (ipBuckets.get(key) ?? []).filter((ts) => now - ts < WINDOW_MS);

  if (prev.length >= maxRequests) {
    const oldest = prev[0] ?? now;
    return {
      allowed: false,
      remaining: 0,
      retryAfterSec: Math.max(
        1,
        Math.ceil((WINDOW_MS - (now - oldest)) / 1000)
      ),
      backend: "memory",
    };
  }

  prev.push(now);
  if (ipBuckets.has(key)) ipBuckets.delete(key);
  ipBuckets.set(key, prev);

  if (ipBuckets.size > MAX_IP_BUCKETS) {
    const oldestBucket = ipBuckets.keys().next().value;
    if (oldestBucket && oldestBucket !== key) {
      ipBuckets.delete(oldestBucket);
    }
  }

  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - prev.length),
    retryAfterSec: 0,
    backend: "memory",
  };
}

/**
 * Distributed-ready IP rate limiter. Uses Upstash Redis REST (`UPSTASH_REDIS_REST_URL` /
 * `UPSTASH_REDIS_REST_TOKEN`) when configured so limits apply across serverless instances,
 * and falls back to bounded in-memory sliding-log tracking otherwise.
 */
export async function checkIpRateLimit(
  ip: string,
  maxRequests = MAX_REQUESTS_PER_WINDOW
): Promise<RateLimitResult> {
  const upstash = getUpstashConfig();
  if (upstash) {
    const now = Date.now();
    const safeIp = (ip || "anonymous").slice(0, 96);
    const windowBucket = Math.floor(now / WINDOW_MS);
    const key = `rl:ip:${safeIp}:w${windowBucket}`;
    const remainingWindowSec = Math.max(
      1,
      Math.ceil(((windowBucket + 1) * WINDOW_MS - now) / 1000)
    );
    try {
      const { count, ttlSec } = await incrementUpstashCounter(
        upstash,
        key,
        WINDOW_SEC
      );
      const allowed = count <= maxRequests;
      return {
        allowed,
        remaining: Math.max(0, maxRequests - count),
        retryAfterSec: allowed ? 0 : Math.min(WINDOW_SEC, Math.max(1, ttlSec || remainingWindowSec)),
        backend: "redis",
      };
    } catch (err) {
      console.warn(
        "[RateLimit] Upstash Redis fallback to local memory:",
        err instanceof Error ? err.message : err
      );
    }
  }

  return checkMemoryIpRateLimit(ip, maxRequests);
}

/**
 * Enforces a global UTC daily cap across `/api/translate` requests (default 2,000/day,
 * override via `TRANSLATE_DAILY_CAP`), preferring Upstash Redis, then atomic Postgres
 * `discover_cache` counters across instances, then bounded in-memory counters.
 */
export async function checkTranslateDailyCap(
  cap = getTranslateDailyCap()
): Promise<RateLimitResult> {
  const now = new Date();
  const retryAfterSec = secondsUntilUtcMidnight(now);
  const day = now.toISOString().slice(0, 10);
  const counterKey = `cap:tr:${day}`;

  if (cap <= 0) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSec,
      backend: getUpstashConfig() ? "redis" : "memory",
    };
  }

  const upstash = getUpstashConfig();
  if (upstash) {
    try {
      const { count } = await incrementUpstashCounter(
        upstash,
        `rl:${counterKey}`,
        retryAfterSec + 60
      );
      const allowed = count <= cap;
      return {
        allowed,
        remaining: Math.max(0, cap - count),
        retryAfterSec: allowed ? 0 : retryAfterSec,
        backend: "redis",
      };
    } catch (err) {
      console.warn(
        "[TranslateCap] Upstash Redis fallback:",
        err instanceof Error ? err.message : err
      );
    }
  }

  if (isDatabaseConfigured()) {
    try {
      const db = getDb() as unknown as {
        execute?: (query: unknown) => Promise<unknown>;
      };
      if (typeof db.execute === "function") {
        const expiresAt = new Date(now.getTime() + (retryAfterSec + 60) * 1000);
        const res = await db.execute(sql`
          INSERT INTO ${discoverCache} (cache_key, payload, expires_at)
          VALUES (${counterKey}, jsonb_build_object('count', 1), ${expiresAt})
          ON CONFLICT (cache_key) DO UPDATE
          SET
            payload = CASE
              WHEN ${discoverCache.expiresAt} <= NOW() THEN jsonb_build_object('count', 1)
              ELSE jsonb_build_object('count', COALESCE((${discoverCache.payload}->>'count')::int, 0) + 1)
            END,
            expires_at = ${expiresAt}
          RETURNING (payload->>'count')::int AS count
        `);
        const rows = Array.isArray(res)
          ? res
          : ((res as { rows?: Array<{ count?: number }> } | null)?.rows ?? []);
        const count = Number((rows[0] as { count?: unknown } | undefined)?.count);
        if (Number.isFinite(count) && count > 0) {
          const allowed = count <= cap;
          return {
            allowed,
            remaining: Math.max(0, cap - count),
            retryAfterSec: allowed ? 0 : retryAfterSec,
            backend: "postgres",
          };
        }
      }
    } catch {
      // Fall through to local memory counter
    }
  }

  const nowMs = now.getTime();
  for (const [k, entry] of dailyMemoryCounters.entries()) {
    if (entry.resetAtMs <= nowMs) dailyMemoryCounters.delete(k);
  }
  const existing = dailyMemoryCounters.get(counterKey);
  const nextCount =
    existing && existing.resetAtMs > nowMs ? existing.count + 1 : 1;
  dailyMemoryCounters.set(counterKey, {
    count: nextCount,
    resetAtMs: nowMs + retryAfterSec * 1000,
  });

  const allowed = nextCount <= cap;
  return {
    allowed,
    remaining: Math.max(0, cap - nextCount),
    retryAfterSec: allowed ? 0 : retryAfterSec,
    backend: "memory",
  };
}

export function resetRateLimitStateForTests(): void {
  ipBuckets.clear();
  dailyMemoryCounters.clear();
}
