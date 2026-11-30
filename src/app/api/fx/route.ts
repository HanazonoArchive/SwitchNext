import { connection } from "next/server";
import { getLiveOrCachedFxRates } from "@/lib/fxService";
import { checkIpRateLimit } from "@/lib/rateLimit";
import { getClientIp, logSecurityEvent } from "@/lib/security/inputSanitizer";

export type { FxRatesResponse } from "@/lib/fxService";

export async function GET(request?: Request): Promise<Response> {
  if (!process.env.VITEST) {
    await connection();
  }
  if (request) {
    const ip = getClientIp(request);
    const url = new URL(request.url);
    if (Array.from(url.searchParams.keys()).length > 0) {
      logSecurityEvent("/api/fx", ip, "unexpected_query_param");
      return Response.json(
        { error: "Invalid FX query parameters." },
        { status: 400 }
      );
    }
    const rate = await checkIpRateLimit(`${ip}:fx`, 120);
    if (!rate.allowed) {
      logSecurityEvent("/api/fx", ip, "rate_limit_exceeded");
      return Response.json(
        { error: `Rate limit exceeded. Try again in ${rate.retryAfterSec}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
      );
    }
  }
  const payload = await getLiveOrCachedFxRates();
  return Response.json(payload);
}
