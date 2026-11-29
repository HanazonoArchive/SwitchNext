import { and, eq, isNull } from "drizzle-orm";
import { DiscoverRequestSchema } from "@/app/api/discover/schema";
import { getDb, isDatabaseConfigured } from "@/db/client";
import { games } from "@/db/schema";
import {
  buildFallbackShelves,
  curateWithDeepSeek,
  planQueryWithDeepSeek,
} from "@/lib/deepseek";
import {
  computeDiscoverCacheKey,
  computeShelfCacheKey,
  getCachedDiscover,
  getCachedJson,
  setCachedDiscover,
  setCachedJson,
} from "@/lib/rateLimit";
import { retrieveAndRankCandidates } from "@/lib/retrieval";
import { isAdvisoryPrompt } from "@/lib/searchMatch";
import type {
  DiscoverFilters,
  DiscoverResponse,
  LibraryEntry,
  SortOrder,
} from "@/lib/types";

const inflightDiscoverRequests = new Map<string, Promise<DiscoverResponse>>();

async function persistGeneratedHooks(shelves: DiscoverResponse["shelves"]) {
  if (!isDatabaseConfigured()) return;
  try {
    const db = getDb();
    const now = new Date();
    for (const shelf of shelves) {
      for (const pick of shelf.picks) {
        if (!pick.game.oneLineHook && pick.fitSummary) {
          await db
            .update(games)
            .set({
              oneLineHook: pick.fitSummary.slice(0, 140),
              enrichedAt: now,
            })
            .where(and(eq(games.id, pick.game.id), isNull(games.enrichedAt)));
        }
      }
    }
  } catch {
    // Non-fatal DB writeback
  }
}

export interface DiscoverExecutionParams {
  filters: DiscoverFilters;
  library: LibraryEntry[];
  sortBy: SortOrder;
  page: number;
  pageSize: number;
  skipAiShelves?: boolean;
}

/**
 * Executes discovery retrieval, ranking, shelf selection, and DB caching with
 * single-flight coalescing across identical cold-start requests.
 */
export async function executeDiscoverRequest(
  rawParams: DiscoverExecutionParams,
  options?: { skipCacheLookup?: boolean }
): Promise<DiscoverResponse> {
  const normalized = DiscoverRequestSchema.parse({
    filters: rawParams.filters,
    library: rawParams.library,
    sortBy: rawParams.sortBy,
    page: rawParams.page,
    pageSize: rawParams.pageSize,
  });

  const filters: DiscoverFilters = normalized.filters;
  const library: LibraryEntry[] = normalized.library;
  const sortBy: SortOrder = normalized.sortBy;
  const { page, pageSize } = normalized;

  const cacheKey = computeDiscoverCacheKey(filters, library, sortBy, page, pageSize);

  if (!options?.skipCacheLookup) {
    const cached = await getCachedDiscover(cacheKey);
    if (cached) {
      return {
        ...cached,
        meta: { ...cached.meta, cacheHit: true },
      };
    }
  }

  const inflight = inflightDiscoverRequests.get(cacheKey);
  if (inflight) {
    return inflight;
  }

  const work = (async (): Promise<DiscoverResponse> => {
    const rawPrompt = filters.prompt?.trim() ?? "";
    const isDirectSearch = Boolean(rawPrompt) && !isAdvisoryPrompt(rawPrompt);

    const planned =
      rawPrompt && !isDirectSearch
        ? await planQueryWithDeepSeek(rawPrompt)
        : { overrides: {}, usedAi: false };

    const retrieval = await retrieveAndRankCandidates({
      library,
      filters,
      overrides: planned.overrides,
      sortBy,
      page,
      pageSize,
    });

    const isRecommendedShelfMode =
      !isDirectSearch && filters.mode !== "all" && sortBy === "recommended";
    const shouldCurateShelves = isRecommendedShelfMode && page === 1;

    const curated = shouldCurateShelves
      ? rawParams.skipAiShelves
        ? {
            shelves: buildFallbackShelves(retrieval.topForAi, filters),
            usedDeepSeek: false,
            modelUsed: "deterministic-prewarm",
            promptTokensApprox: 0,
          }
        : await curateWithDeepSeek({
            ranked: retrieval.topForAi,
            library,
            filters,
            coldStart: retrieval.coldStart,
          })
      : {
          shelves: [],
          usedDeepSeek: false,
          modelUsed: "deterministic-page-browse",
          promptTokensApprox: 0,
        };

    let browseResults = retrieval.ranked;
    let browseTotal = retrieval.totalEligible;
    let effectivePage = retrieval.page;
    let effectiveTotalPages = retrieval.totalPages;

    if (isRecommendedShelfMode) {
      const shelfCacheKey = computeShelfCacheKey(filters, library);
      let shelfIds: number[] = [];
      let shelfCanonicals: string[] = [];

      if (shouldCurateShelves) {
        shelfIds = Array.from(
          new Set(curated.shelves.flatMap((s) => s.picks.map((p) => p.game.id)))
        );
        shelfCanonicals = Array.from(
          new Set(
            curated.shelves.flatMap((s) =>
              s.picks.map((p) => p.game.canonicalGameId)
            )
          )
        );
        await setCachedJson(shelfCacheKey, { shelfIds, shelfCanonicals }, 24);
      } else {
        const cachedShelfIds = await getCachedJson<{
          shelfIds: number[];
          shelfCanonicals: string[];
        }>(shelfCacheKey);
        if (cachedShelfIds) {
          shelfIds = cachedShelfIds.shelfIds;
          shelfCanonicals = cachedShelfIds.shelfCanonicals;
        } else {
          const fallbackShelves = buildFallbackShelves(retrieval.topForAi, filters);
          shelfIds = Array.from(
            new Set(fallbackShelves.flatMap((s) => s.picks.map((p) => p.game.id)))
          );
          shelfCanonicals = Array.from(
            new Set(
              fallbackShelves.flatMap((s) =>
                s.picks.map((p) => p.game.canonicalGameId)
              )
            )
          );
        }
      }

      const shelfIdSet = new Set(shelfIds);
      const shelfCanonSet = new Set(shelfCanonicals);
      const remaining = retrieval.rankedAll.filter(
        (r) =>
          !shelfIdSet.has(r.game.id) &&
          !shelfCanonSet.has(r.game.canonicalGameId)
      );
      browseTotal = remaining.length;
      effectiveTotalPages = Math.max(
        1,
        Math.ceil(browseTotal / retrieval.pageSize)
      );
      effectivePage = Math.max(1, Math.min(page, effectiveTotalPages));
      const start = (effectivePage - 1) * retrieval.pageSize;
      browseResults = remaining.slice(start, start + retrieval.pageSize);
    }

    const response: DiscoverResponse = {
      shelves: curated.shelves,
      browseResults,
      meta: {
        aiCurated: curated.usedDeepSeek || planned.usedAi,
        cacheHit: false,
        totalEligible: retrieval.totalEligible,
        browseTotal,
        availableGenres: retrieval.availableGenres,
        candidatesSentToAi: shouldCurateShelves ? retrieval.topForAi.length : 0,
        promptTokensApprox: curated.promptTokensApprox,
        coldStart: retrieval.coldStart,
        dataSourceMode: retrieval.dataSourceMode,
        page: effectivePage,
        pageSize: retrieval.pageSize,
        totalPages: effectiveTotalPages,
        plannedOverrides: planned.overrides,
      },
    };

    if (curated.usedDeepSeek) {
      await persistGeneratedHooks(curated.shelves);
    }

    await setCachedDiscover(cacheKey, response, 24);
    return response;
  })();

  inflightDiscoverRequests.set(cacheKey, work);
  try {
    return await work;
  } finally {
    inflightDiscoverRequests.delete(cacheKey);
  }
}
