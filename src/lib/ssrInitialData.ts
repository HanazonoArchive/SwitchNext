import { cacheLife } from "next/cache";
import { isDatabaseConfigured } from "@/db/client";
import { DEFAULT_USD_FX_RATES } from "./currency";
import { executeDiscoverRequest } from "./discoverService";
import { getLiveOrCachedFxRates, type FxRatesResponse } from "./fxService";
import { DEFAULT_FILTERS, PAGE_SIZE } from "./storage/catalogConstants";
import type { DiscoverResponse } from "./types";

const FALLBACK_FX_RATES: FxRatesResponse = {
  base: "USD",
  rates: DEFAULT_USD_FX_RATES,
  updatedAt: "",
  cached: false,
  source: "fallback",
};

/**
 * Fetches and caches live FX currency conversion rates on the server.
 */
export async function getSsrFxRates(): Promise<FxRatesResponse> {
  "use cache";
  cacheLife("minutes");
  return getLiveOrCachedFxRates().catch(() => FALLBACK_FX_RATES);
}

/**
 * Computes and caches the cold-start default discovery payload and FX rates on the server
 * using Next.js Cache Components (`'use cache'` + `cacheLife("minutes")`), eliminating
 * client-side API waterfalls on initial page load.
 */
export async function getSsrInitialDiscovery(): Promise<{
  initialData: DiscoverResponse | null;
  initialFxRates: FxRatesResponse;
}> {
  "use cache";
  cacheLife("minutes");

  const discoverPromise = isDatabaseConfigured()
    ? executeDiscoverRequest({
        filters: DEFAULT_FILTERS,
        library: [],
        sortBy: "recommended",
        page: 1,
        pageSize: PAGE_SIZE,
        includeShelves: true,
      }).catch(() => null)
    : Promise.resolve(null);

  const [initialData, initialFxRates] = await Promise.all([
    discoverPromise,
    getSsrFxRates(),
  ]);

  return { initialData, initialFxRates };
}
