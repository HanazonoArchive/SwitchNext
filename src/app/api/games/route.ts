import { NextRequest } from "next/server";
import { z } from "zod";
import { checkIpRateLimit } from "@/lib/rateLimit";
import { searchGamesCatalog } from "@/lib/retrieval";
import {
  getClientIp,
  hasOnlyAllowedQueryParams,
  logSecurityEvent,
  safePublicApiError,
  sanitizeTextInput,
} from "@/lib/security/inputSanitizer";

const ALLOWED_GAMES_PARAMS = new Set([
  "q",
  "hideSlop",
  "limit",
  "offset",
  "sort",
]);

const GamesQuerySchema = z.object({
  q: z
    .string()
    .max(120)
    .transform((v) => sanitizeTextInput(v, 120))
    .default(""),
  hideSlop: z.boolean().default(true),
  limit: z.number().int().min(1).max(200).default(30),
  offset: z.number().int().min(0).max(20000).default(0),
  sort: z.enum(["az", "quality"]).default("quality"),
});

export async function GET(request: NextRequest) {
  const ip = getClientIp(request);
  const { searchParams } = request.nextUrl;

  if (!hasOnlyAllowedQueryParams(searchParams, ALLOWED_GAMES_PARAMS)) {
    logSecurityEvent("/api/games", ip, "unexpected_query_param");
    return Response.json(
      { error: "Invalid catalog query parameters." },
      { status: 400 }
    );
  }

  const rate = await checkIpRateLimit(`${ip}:games`);
  if (!rate.allowed) {
    logSecurityEvent("/api/games", ip, "rate_limit_exceeded");
    return Response.json(
      { error: `Rate limit exceeded. Try again in ${rate.retryAfterSec}s.` },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
    );
  }

  const limitRaw = Number(searchParams.get("limit") ?? "30");
  const offsetRaw = Number(searchParams.get("offset") ?? "0");
  const hideSlopParam = searchParams.get("hideSlop");
  const sortParam = searchParams.get("sort");

  if (
    (hideSlopParam !== null &&
      hideSlopParam !== "true" &&
      hideSlopParam !== "false") ||
    (sortParam !== null && sortParam !== "az" && sortParam !== "quality")
  ) {
    logSecurityEvent("/api/games", ip, "invalid_enum_param");
    return Response.json(
      { error: "Invalid catalog query parameters." },
      { status: 400 }
    );
  }

  const parsed = GamesQuerySchema.safeParse({
    q: (searchParams.get("q") ?? "").slice(0, 120),
    hideSlop: hideSlopParam !== "false",
    limit: Number.isFinite(limitRaw)
      ? Math.max(1, Math.min(200, Math.trunc(limitRaw)))
      : 30,
    offset: Number.isFinite(offsetRaw)
      ? Math.max(0, Math.min(20000, Math.trunc(offsetRaw)))
      : 0,
    sort: sortParam === "az" ? "az" : "quality",
  });

  if (!parsed.success) {
    logSecurityEvent("/api/games", ip, "schema_validation_failed");
    return Response.json(
      { error: "Invalid catalog query parameters." },
      { status: 400 }
    );
  }

  try {
    const result = await searchGamesCatalog(parsed.data);
    return Response.json(result);
  } catch (err) {
    const publicMsg = safePublicApiError(
      "[/api/games] Catalog query error:",
      err,
      "Catalog search is temporarily unavailable."
    );
    return Response.json({ error: publicMsg }, { status: 500 });
  }
}
