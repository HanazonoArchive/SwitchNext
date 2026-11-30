import { z } from "zod";
import { LibraryEntrySchema } from "@/app/api/discover/schema";
import { computePersonalizedGameFit } from "@/lib/catalog/gameLookup";
import { checkIpRateLimit } from "@/lib/rateLimit";
import {
  getClientIp,
  logSecurityEvent,
  readBoundedJsonBody,
  safePublicApiError,
} from "@/lib/security/inputSanitizer";

const MAX_GAME_FIT_BODY_BYTES = 64 * 1024;

const GameFitRequestSchema = z
  .object({
    gameId: z.number().int().positive().max(10_000_000),
    library: z.array(LibraryEntrySchema).max(300).default([]),
  })
  .strict();

export async function POST(request: Request) {
  const ip = getClientIp(request);
  const bodyResult = await readBoundedJsonBody(request, MAX_GAME_FIT_BODY_BYTES);
  if (!bodyResult.ok) {
    logSecurityEvent("/api/games/fit", ip, bodyResult.error);
    return Response.json(
      { error: bodyResult.error },
      { status: bodyResult.status }
    );
  }

  const parsed = GameFitRequestSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    logSecurityEvent("/api/games/fit", ip, "schema_validation_failed");
    return Response.json(
      { error: "Invalid game or library payload." },
      { status: 400 }
    );
  }

  const rate = await checkIpRateLimit(`${ip}:games-fit`);
  if (!rate.allowed) {
    logSecurityEvent("/api/games/fit", ip, "rate_limit_exceeded");
    return Response.json(
      { error: `Rate limit exceeded. Try again in ${rate.retryAfterSec}s.` },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
    );
  }

  try {
    const result = await computePersonalizedGameFit(parsed.data);
    if (!result) {
      return Response.json({ error: "Game not found." }, { status: 404 });
    }
    return Response.json(result);
  } catch (err) {
    const publicMsg = safePublicApiError(
      "[/api/games/fit] Score computation error:",
      err,
      "Game fit scoring is temporarily unavailable."
    );
    return Response.json({ error: publicMsg }, { status: 500 });
  }
}
