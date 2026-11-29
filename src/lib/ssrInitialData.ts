import { cacheLife } from "next/cache";
import { isDatabaseConfigured } from "@/db/client";
import { DEFAULT_USD_FX_RATES } from "./currency";
import { executeDiscoverRequest } from "./discoverService";
import { getLiveOrCachedFxRates, type FxRatesResponse } from "./fxService";
import { DEFAULT_FILTERS, PAGE_SIZE } from "./storage/catalogConstants";
import type { DiscoverResponse } from "./types";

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

  const fallbackFx: FxRatesResponse = {
    base: "USD",
    rates: DEFAULT_USD_FX_RATES,
    updatedAt: "",
    cached: false,
    source: "fallback",
  };

  const fxPromise = getLiveOrCachedFxRates().catch(() => fallbackFx);
  const discoverPromise = isDatabaseConfigured()
    ? executeDiscoverRequest({
        filters: DEFAULT_FILTERS,
        library: [],
        sortBy: "recommended",
        page: 1,
        pageSize: PAGE_SIZE,
      }).catch(() => null)
    : Promise.resolve(null);

  const [initialData, initialFxRates] = await Promise.all([
    discoverPromise,
    fxPromise,
  ]);

  return { initialData, initialFxRates };
}
