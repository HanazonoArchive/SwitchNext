import { isDatabaseConfigured } from "@/db/client";
import { invalidateCatalogMemoryCache } from "./catalog/loader";
import { executeDiscoverRequest } from "./discoverService";
import { getLiveOrCachedFxRates } from "./fxService";
import { DEFAULT_FILTERS, PAGE_SIZE } from "./storage/catalogConstants";
import type { ConsoleTarget, DiscoveryMode } from "./types";

const PREWARM_TARGETS: Array<{
  consoleTarget: ConsoleTarget;
  mode: DiscoveryMode;
  includeShelves: boolean;
}> = [
  { consoleTarget: "switch1", mode: "balanced", includeShelves: true },
  { consoleTarget: "switch1", mode: "balanced", includeShelves: false },
  { consoleTarget: "switch1", mode: "all", includeShelves: false },
  { consoleTarget: "switch1", mode: "top_rated", includeShelves: false },
  { consoleTarget: "switch1", mode: "hidden_gems", includeShelves: false },
  { consoleTarget: "switch1", mode: "new_releases", includeShelves: false },
  { consoleTarget: "switch1", mode: "on_sale", includeShelves: false },
  { consoleTarget: "switch2", mode: "balanced", includeShelves: false },
  { consoleTarget: "switch2", mode: "switch2_picks", includeShelves: false },
];

/**
 * Warms Neon `discover_cache` and FX cache entries after catalog sync so
 * cold visitors receive cached payloads without hitting LLM or catalog computation.
 */
export async function prewarmDefaultDiscoverCache(options?: {
  skipAiShelves?: boolean;
}): Promise<number> {
  if (!isDatabaseConfigured()) return 0;

  invalidateCatalogMemoryCache();
  await getLiveOrCachedFxRates().catch(() => undefined);

  let warmed = 0;
  for (const target of PREWARM_TARGETS) {
    try {
      await executeDiscoverRequest({
        filters: {
          ...DEFAULT_FILTERS,
          consoleTarget: target.consoleTarget,
          mode: target.mode,
          hideSlop: target.mode !== "all",
          hideCloud: target.mode !== "all",
          originFilter: target.mode === "all" ? "all" : DEFAULT_FILTERS.originFilter,
        },
        library: [],
        sortBy: "recommended",
        page: 1,
        pageSize: PAGE_SIZE,
        includeShelves: target.includeShelves,
        skipAiShelves: options?.skipAiShelves ?? false,
      });
      warmed++;
    } catch {
      // Non-fatal prewarm failure
    }
  }

  return warmed;
}
