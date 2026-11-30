import { z } from "zod";
import { getCachedJson, setCachedJson } from "@/lib/cache";
import { fetchEuDlcs, fetchJpDlcs, normalizeGameTitle } from "@/lib/eshop/dlcLookup";
import { checkIpRateLimit } from "@/lib/rateLimit";
import {
  getClientIp,
  hasOnlyAllowedQueryParams,
  logSecurityEvent,
  sanitizeTextInput,
  toSafeHttpUrl,
} from "@/lib/security/inputSanitizer";
import type { DlcItem } from "@/lib/types";

const ALLOWED_DLC_PARAMS = new Set(["gameId", "title", "euUrl", "jp"]);

const NINTENDO_EU_DOMAINS = [
  "nintendo.com",
  "nintendo.co.uk",
  "nintendo.de",
  "nintendo.fr",
  "nintendo.es",
  "nintendo.it",
  "nintendo.nl",
  "nintendo-europe.com",
] as const;

const DlcQuerySchema = z.object({
  title: z
    .string()
    .max(200)
    .transform((v) => sanitizeTextInput(v, 200))
    .refine((v) => v.length >= 1, { message: "Missing title" }),
  gameId: z
    .string()
    .regex(/^[a-zA-Z0-9_-]{1,64}$/)
    .optional(),
  euUrl: z.string().max(500).optional(),
  jpHint: z.boolean().default(false),
});

export async function GET(req: Request): Promise<Response> {
  const ip = getClientIp(req);
  const url = new URL(req.url);

  if (!hasOnlyAllowedQueryParams(url.searchParams, ALLOWED_DLC_PARAMS)) {
    logSecurityEvent("/api/dlc", ip, "unexpected_query_param");
    return Response.json(
      { error: "Invalid DLC query parameters." },
      { status: 400 }
    );
  }

  const rate = await checkIpRateLimit(`${ip}:dlc`, 90);
  if (!rate.allowed) {
    logSecurityEvent("/api/dlc", ip, "rate_limit_exceeded");
    return Response.json(
      { error: `Rate limit exceeded. Try again in ${rate.retryAfterSec}s.` },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
    );
  }

  const parsed = DlcQuerySchema.safeParse({
    title: url.searchParams.get("title") ?? "",
    gameId: url.searchParams.get("gameId")?.trim() || undefined,
    euUrl: url.searchParams.get("euUrl")?.trim() || undefined,
    jpHint:
      url.searchParams.get("jp") === "1" || url.searchParams.get("jp") === "true",
  });

  if (!parsed.success) {
    logSecurityEvent("/api/dlc", ip, "schema_validation_failed");
    return Response.json({ error: "Invalid DLC query parameters." }, { status: 400 });
  }

  const { title, gameId, euUrl, jpHint } = parsed.data;
  const safeEuUrl = toSafeHttpUrl(euUrl, NINTENDO_EU_DOMAINS);

  const cacheKey = `dlc:v1:${gameId || normalizeGameTitle(title)}`;
  const cached = await getCachedJson<{ dlcs: DlcItem[] }>(cacheKey);
  if (cached) {
    return Response.json({ dlcs: cached.dlcs, cached: true });
  }

  try {
    let dlcs = jpHint ? [] : await fetchEuDlcs(title, safeEuUrl);
    if (dlcs.length === 0) {
      dlcs = await fetchJpDlcs(title);
    }

    await setCachedJson(cacheKey, { dlcs }, 168, dlcs.length > 0);
    return Response.json({ dlcs, cached: false });
  } catch (err) {
    console.warn("[/api/dlc] Non-fatal lookup failure:", err);
    return Response.json({ dlcs: [], cached: false });
  }
}
