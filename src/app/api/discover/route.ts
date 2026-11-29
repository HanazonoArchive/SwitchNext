import { executeDiscoverRequest } from "@/lib/discoverService";
import {
  checkIpRateLimit,
  computeDiscoverCacheKey,
  getCachedDiscover,
} from "@/lib/rateLimit";
import { DiscoverRequestSchema } from "./schema";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = DiscoverRequestSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: "Invalid request fields", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const { filters, library, sortBy, page, pageSize } = parsed.data;
  const cacheKey = computeDiscoverCacheKey(filters, library, sortBy, page, pageSize);
  const cached = await getCachedDiscover(cacheKey);
  if (cached) {
    return Response.json({
      ...cached,
      meta: { ...cached.meta, cacheHit: true },
    });
  }

  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "local-client";
  const rate = checkIpRateLimit(ip);
  if (!rate.allowed) {
    return Response.json(
      { error: `Rate limit exceeded. Try again in ${rate.retryAfterSec}s.` },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
    );
  }

  try {
    const response = await executeDiscoverRequest(
      { filters, library, sortBy, page, pageSize },
      { skipCacheLookup: true }
    );
    return Response.json(response);
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : "Failed to load catalog from Neon Postgres";
    return Response.json({ error: msg }, { status: 500 });
  }
}
