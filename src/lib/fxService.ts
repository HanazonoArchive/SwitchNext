import { DEFAULT_USD_FX_RATES, ESHOP_CURRENCY_CODES } from "@/lib/currency";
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
let inflightFxPromise: Promise<FxRatesResponse> | null = null;

function pickEshopRates(
  rawRates: Record<string, number> | undefined
): Record<string, number> {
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

async function resolveFxRates(): Promise<FxRatesResponse> {
  const now = Date.now();
  const dbCached = await getCachedJson<FxRatesResponse>(FX_CACHE_KEY).catch(
    () => null
  );
  if (dbCached && dbCached.rates && typeof dbCached.rates.USD === "number") {
    memoryFxCache = { savedAt: now, payload: dbCached };
    return {
      ...dbCached,
      cached: true,
      source: "cache",
    };
  }

  try {
    const res = await fetch("https://open.er-api.com/v6/latest/USD", {
      signal: AbortSignal.timeout(5000),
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
    return payload;
  } catch (err) {
    console.warn("[FX] Falling back to bundled rates:", err);
    return {
      base: "USD",
      rates: DEFAULT_USD_FX_RATES,
      updatedAt: new Date().toISOString(),
      cached: false,
      source: "fallback",
    };
  }
}

/**
 * Returns live, DB-cached, or fallback USD FX rates with single-flight coalescing.
 */
export async function getLiveOrCachedFxRates(): Promise<FxRatesResponse> {
  const now = Date.now();
  if (memoryFxCache && now - memoryFxCache.savedAt < FX_MEMORY_TTL_MS) {
    return {
      ...memoryFxCache.payload,
      cached: true,
      source: "cache",
    };
  }

  if (inflightFxPromise) {
    return inflightFxPromise;
  }

  inflightFxPromise = resolveFxRates().finally(() => {
    inflightFxPromise = null;
  });
  return inflightFxPromise;
}
