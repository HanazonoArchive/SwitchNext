import { z } from "zod";
import { getCachedJson, setCachedJson } from "@/lib/cache";
import { fetchLiveNintendoPrices } from "@/lib/eshop/livePrices";
import { getLiveOrCachedFxRates } from "@/lib/fxService";
import { checkIpRateLimit } from "@/lib/rateLimit";
import {
  getClientIp,
  hasOnlyAllowedQueryParams,
  logSecurityEvent,
} from "@/lib/security/inputSanitizer";
import type { RegionCode } from "@/lib/types";

const ALLOWED_PRICES_PARAMS = new Set([
  "gameId",
  "usNsuid",
  "euNsuid",
  "jpNsuid",
]);

const NsuidField = z
  .string()
  .regex(/^\d{10,20}$/)
  .optional();

const LivePricesQuerySchema = z
  .object({
    gameId: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{1,64}$/)
      .optional(),
    usNsuid: NsuidField,
    euNsuid: NsuidField,
    jpNsuid: NsuidField,
  })
  .refine((v) => Boolean(v.usNsuid || v.euNsuid || v.jpNsuid), {
    message: "At least one NSUID is required",
  });

export interface LiveOfferUpdate {
  region: RegionCode;
  nsuid: string;
  salesStatus: "onsale" | "delisted" | "unreleased" | "not_found";
  currency: "USD" | "GBP" | "JPY";
  regularPrice: number | null;
  salePrice: number | null;
  priceUsdEquiv: number | null;
  discountPct: number;
}

function toUsdEquiv(
  amount: number | null,
  currency: "USD" | "GBP" | "JPY",
  rates: Record<string, number>
): number | null {
  if (amount == null || !Number.isFinite(amount) || amount < 0) return null;
  const rate = rates[currency] ?? 1;
  if (!rate || rate <= 0) return amount;
  return Number((amount / rate).toFixed(2));
}

export async function GET(req: Request): Promise<Response> {
  const ip = getClientIp(req);
  const url = new URL(req.url);

  if (!hasOnlyAllowedQueryParams(url.searchParams, ALLOWED_PRICES_PARAMS)) {
    logSecurityEvent("/api/prices", ip, "unexpected_query_param");
    return Response.json(
      { error: "Invalid live price query parameters." },
      { status: 400 }
    );
  }

  const rate = await checkIpRateLimit(`${ip}:prices`, 120);
  if (!rate.allowed) {
    logSecurityEvent("/api/prices", ip, "rate_limit_exceeded");
    return Response.json(
      { error: `Rate limit exceeded. Try again in ${rate.retryAfterSec}s.` },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
    );
  }

  const parsed = LivePricesQuerySchema.safeParse({
    gameId: url.searchParams.get("gameId")?.trim() || undefined,
    usNsuid: url.searchParams.get("usNsuid")?.trim() || undefined,
    euNsuid: url.searchParams.get("euNsuid")?.trim() || undefined,
    jpNsuid: url.searchParams.get("jpNsuid")?.trim() || undefined,
  });

  if (!parsed.success) {
    logSecurityEvent("/api/prices", ip, "schema_validation_failed");
    return Response.json(
      { error: "Invalid live price query parameters." },
      { status: 400 }
    );
  }

  const { gameId, usNsuid, euNsuid, jpNsuid } = parsed.data;
  const cacheKey = `price:v1:${gameId ?? "anon"}:${usNsuid ?? ""}:${euNsuid ?? ""}:${jpNsuid ?? ""}`;
  const cached = await getCachedJson<{ offers: LiveOfferUpdate[] }>(cacheKey);
  if (cached) {
    return Response.json({ offers: cached.offers, cached: true });
  }

  try {
    const fx = await getLiveOrCachedFxRates();
    const [usMap, euMap, jpMap] = await Promise.all([
      usNsuid
        ? fetchLiveNintendoPrices("US", "en", [usNsuid], { concurrency: 1, timeoutMs: 5000 })
        : Promise.resolve(new Map()),
      euNsuid
        ? fetchLiveNintendoPrices("GB", "en", [euNsuid], { concurrency: 1, timeoutMs: 5000 })
        : Promise.resolve(new Map()),
      jpNsuid
        ? fetchLiveNintendoPrices("JP", "ja", [jpNsuid], { concurrency: 1, timeoutMs: 5000 })
        : Promise.resolve(new Map()),
    ]);

    const offers: LiveOfferUpdate[] = [];
    const regionSpecs: Array<{
      region: RegionCode;
      nsuid: string | undefined;
      currency: "USD" | "GBP" | "JPY";
      map: Map<string, { salesStatus: string; regularPrice: number | null; salePrice: number | null; discountPct: number }>;
    }> = [
      { region: "US", nsuid: usNsuid, currency: "USD", map: usMap },
      { region: "EU", nsuid: euNsuid, currency: "GBP", map: euMap },
      { region: "JP", nsuid: jpNsuid, currency: "JPY", map: jpMap },
    ];

    for (const spec of regionSpecs) {
      if (!spec.nsuid) continue;
      const live = spec.map.get(spec.nsuid);
      if (!live) continue;

      if (live.salesStatus === "onsale" && live.regularPrice != null) {
        const effRaw = live.salePrice ?? live.regularPrice;
        offers.push({
          region: spec.region,
          nsuid: spec.nsuid,
          salesStatus: "onsale",
          currency: spec.currency,
          regularPrice: live.regularPrice,
          salePrice: live.salePrice,
          priceUsdEquiv: toUsdEquiv(effRaw, spec.currency, fx.rates),
          discountPct: live.discountPct,
        });
      } else if (live.salesStatus === "sales_termination") {
        offers.push({
          region: spec.region,
          nsuid: spec.nsuid,
          salesStatus: "delisted",
          currency: spec.currency,
          regularPrice: null,
          salePrice: null,
          priceUsdEquiv: null,
          discountPct: 0,
        });
      } else if (live.salesStatus === "unreleased") {
        offers.push({
          region: spec.region,
          nsuid: spec.nsuid,
          salesStatus: "unreleased",
          currency: spec.currency,
          regularPrice: live.regularPrice,
          salePrice: null,
          priceUsdEquiv: toUsdEquiv(live.regularPrice, spec.currency, fx.rates),
          discountPct: 0,
        });
      }
    }

    if (offers.length > 0) {
      await setCachedJson(cacheKey, { offers }, 0.5, false);
    }
    return Response.json({ offers, cached: false });
  } catch (err) {
    console.warn("[/api/prices] Non-fatal live price lookup failure:", err);
    return Response.json({ offers: [], cached: false });
  }
}
