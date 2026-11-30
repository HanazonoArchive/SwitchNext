const WINDOW_MS = 10 * 60 * 1000;
const MAX_REQUESTS_PER_WINDOW = 150;
const MAX_IP_BUCKETS = 2000;

const ipBuckets = new Map<string, number[]>();

/**
 * Fixed-window sliding-log IP rate limiter backed by bounded per-instance memory.
 * Best paired with edge/proxy rate limiting or Redis/Upstash on multi-instance serverless hosts.
 */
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
      retryAfterSec: Math.max(
        1,
        Math.ceil((WINDOW_MS - (now - oldest)) / 1000)
      ),
    };
  }

  prev.push(now);
  // Refresh insertion recency so active buckets are retained over stale ones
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
    remaining: maxRequests - prev.length,
    retryAfterSec: 0,
  };
}
