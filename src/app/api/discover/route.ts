import { computeDiscoverCacheKey, getCachedDiscover } from "@/lib/cache";
import { executeDiscoverRequest } from "@/lib/discoverService";
import { checkIpRateLimit } from "@/lib/rateLimit";
import {
  getClientIp,
  logSecurityEvent,
  readBoundedJsonBody,
  safePublicApiError,
} from "@/lib/security/inputSanitizer";
import { DiscoverRequestSchema } from "./schema";

const MAX_DISCOVER_BODY_BYTES = 64 * 1024;

export async function POST(request: Request) {
  const ip = getClientIp(request);
  const bodyResult = await readBoundedJsonBody(request, MAX_DISCOVER_BODY_BYTES);
  if (!bodyResult.ok) {
    logSecurityEvent("/api/discover", ip, bodyResult.error);
    return Response.json(
      { error: bodyResult.error },
      { status: bodyResult.status }
    );
  }

  const parsed = DiscoverRequestSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    logSecurityEvent("/api/discover", ip, "schema_validation_failed");
    return Response.json(
      { error: "Invalid filter or search parameters." },
      { status: 400 }
    );
  }

  const { filters, library, sortBy, page, pageSize, includeShelves } = parsed.data;
  const cacheKey = computeDiscoverCacheKey(
    filters,
    library,
    sortBy,
    page,
    pageSize,
    includeShelves
  );
  const cached = await getCachedDiscover(cacheKey);
  if (cached) {
    return Response.json({
      ...cached,
      meta: { ...cached.meta, cacheHit: true },
    });
  }

  const rate = await checkIpRateLimit(`${ip}:discover`);
  if (!rate.allowed) {
    logSecurityEvent("/api/discover", ip, "rate_limit_exceeded");
    return Response.json(
      { error: `Rate limit exceeded. Try again in ${rate.retryAfterSec}s.` },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
    );
  }

  try {
    const response = await executeDiscoverRequest(
      { filters, library, sortBy, page, pageSize, includeShelves },
      { skipCacheLookup: true }
    );
    return Response.json(response);
  } catch (err) {
    const publicMsg = safePublicApiError(
      "[/api/discover] Catalog discovery error:",
      err,
      "Catalog service is temporarily unavailable. Please try again in a moment."
    );
    return Response.json({ error: publicMsg }, { status: 500 });
  }
}
