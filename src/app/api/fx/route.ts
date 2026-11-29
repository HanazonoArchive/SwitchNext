import { connection } from "next/server";
import {
  DEFAULT_USD_FX_RATES,
  ESHOP_CURRENCY_CODES,
} from "@/lib/currency";
import { getCachedJson, setCachedJson } from "@/lib/rateLimit";

const FX_CACHE_KEY = "fx:usd";
const FX_CACHE_TTL_HOURS = 6;
const FX_MEMORY_TTL_MS = 6 * 3600 * 1000;

export interface FxRatesResponse {
  base: "USD";
  rates: Record<string, number>;
  updatedAt: string;
  cached: boolean;
  source: "live" | "cache" | "fallback";
}

let memoryFxCache: { savedAt: number; payload: FxRatesResponse } | null = null;

function pickEshopRates(rawRates: Record<string, number> | undefined): Record<string, number> {
  const picked: Record<string, number> = { ...DEFAULT_USD_FX_RATES };
  if (!rawRates) return picked;

  for (const code of ESHOP_CURRENCY_CODES) {
    const val = rawRates[code];
    if (typeof val === "number" && Number.isFinite(val) && val > 0) {
      picked[code] = val;
    }
  }
  picked.USD = 1;
  return picked;
}

export async function GET(): Promise<Response> {
  if (!process.env.VITEST) {
    await connection();
  }
  const now = Date.now();
  if (memoryFxCache && now - memoryFxCache.savedAt < FX_MEMORY_TTL_MS) {
    return Response.json({
      ...memoryFxCache.payload,
      cached: true,
      source: "cache",
    });
  }

  const dbCached = await getCachedJson<FxRatesResponse>(FX_CACHE_KEY).catch(
    () => null
  );
  if (dbCached && dbCached.rates && typeof dbCached.rates.USD === "number") {
    memoryFxCache = { savedAt: now, payload: dbCached };
    return Response.json({
      ...dbCached,
      cached: true,
      source: "cache",
    });
  }

  try {
    const res = await fetch("https://open.er-api.com/v6/latest/USD", {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      throw new Error(`FX HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
      rates?: Record<string, number>;
      time_last_update_utc?: string;
    };

    const payload: FxRatesResponse = {
      base: "USD",
      rates: pickEshopRates(json.rates),
      updatedAt: json.time_last_update_utc ?? new Date().toISOString(),
      cached: false,
      source: "live",
    };

    memoryFxCache = { savedAt: now, payload };
    await setCachedJson(FX_CACHE_KEY, payload, FX_CACHE_TTL_HOURS).catch(
      () => undefined
    );
    return Response.json(payload);
  } catch (err) {
    console.warn("[/api/fx] Falling back to bundled rates:", err);
    return Response.json({
      base: "USD",
      rates: DEFAULT_USD_FX_RATES,
      updatedAt: new Date().toISOString(),
      cached: false,
      source: "fallback",
    } satisfies FxRatesResponse);
  }
}
