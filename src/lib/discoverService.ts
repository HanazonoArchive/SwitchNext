import { DiscoverRequestSchema } from "@/app/api/discover/schema";
import { fetchFullSummariesByIds } from "@/lib/catalog/loader";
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
} from "@/lib/cache";
import { retrieveAndRankCandidates } from "@/lib/retrieval";
import { isAdvisoryPrompt } from "@/lib/searchMatch";
import type {
  DiscoverFilters,
  DiscoverResponse,
  LibraryEntry,
  SortOrder,
} from "@/lib/types";

const inflightDiscoverRequests = new Map<string, Promise<DiscoverResponse>>();

export interface DiscoverExecutionParams {
  filters: DiscoverFilters;
  library: LibraryEntry[];
  sortBy: SortOrder;
  page: number;
  pageSize: number;
  includeShelves?: boolean;
  skipAiShelves?: boolean;
}

/**
 * Executes discovery retrieval, ranking, shelf selection, and cache storage.
 * Writes persistent Neon `discover_cache` rows strictly for clean shared queries
 * (no user prompt and empty library) so untrusted inputs never bloat or poison Postgres.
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
    includeShelves: rawParams.includeShelves,
  });

  const filters: DiscoverFilters = normalized.filters;
  const library: LibraryEntry[] = normalized.library;
  const sortBy: SortOrder = normalized.sortBy;
  const { page, pageSize, includeShelves } = normalized;

  const cacheKey = computeDiscoverCacheKey(
    filters,
    library,
    sortBy,
    page,
    pageSize,
    includeShelves
  );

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
    const isSharedCacheableView =
      library.length === 0 &&
      !rawPrompt &&
      (filters.starterVibes?.length ?? 0) === 0;

    const planned =
      rawPrompt && !isDirectSearch
        ? await planQueryWithDeepSeek(rawPrompt)
        : { overrides: {}, usedAi: false };

    const isRecommendedShelfMode =
      includeShelves &&
      !isDirectSearch &&
      filters.mode !== "all" &&
      sortBy === "recommended";
    const shouldCurateShelves = isRecommendedShelfMode && page === 1;
    const shelfCacheKey = isRecommendedShelfMode
      ? computeShelfCacheKey(filters, library)
      : "";
    const preloadedShelfIds =
      isRecommendedShelfMode && !shouldCurateShelves
        ? await getCachedJson<{ shelfIds: number[]; shelfCanonicals: string[] }>(
            shelfCacheKey
          )
        : null;

    const retrieval = await retrieveAndRankCandidates({
      library,
      filters,
      overrides: planned.overrides,
      sortBy,
      page,
      pageSize,
      excludeGameIds: preloadedShelfIds?.shelfIds,
      excludeCanonicalIds: preloadedShelfIds?.shelfCanonicals,
      needShelfPool: shouldCurateShelves,
    });

    const curated = shouldCurateShelves
      ? rawParams.skipAiShelves
        ? {
            shelves: buildFallbackShelves(retrieval.topForAi, filters, library),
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
        await setCachedJson(
          shelfCacheKey,
          { shelfIds, shelfCanonicals },
          24,
          isSharedCacheableView
        );
      } else if (preloadedShelfIds) {
        shelfIds = preloadedShelfIds.shelfIds;
        shelfCanonicals = preloadedShelfIds.shelfCanonicals;
      } else if (!retrieval.isColdSqlSlice) {
        const fallbackShelves = buildFallbackShelves(
          retrieval.topForAi,
          filters,
          library
        );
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

      const shelfIdSet = new Set(shelfIds);
      const shelfCanonSet = new Set(shelfCanonicals);
      const remaining = retrieval.excludedShelvesInSql
        ? retrieval.rankedAll
        : retrieval.rankedAll.filter(
            (r) =>
              !shelfIdSet.has(r.game.id) &&
              !shelfCanonSet.has(r.game.canonicalGameId)
          );
      if (retrieval.isColdSqlSlice) {
        browseTotal = retrieval.excludedShelvesInSql
          ? retrieval.totalEligible
          : Math.max(
              remaining.length,
              retrieval.totalEligible - shelfIdSet.size
            );
        effectiveTotalPages = Math.max(
          1,
          Math.ceil(browseTotal / retrieval.pageSize)
        );
        effectivePage = Math.max(1, Math.min(page, effectiveTotalPages));
        const localStart = Math.max(
          0,
          (effectivePage - 1) * retrieval.pageSize - (retrieval.sqlSliceOffset ?? 0)
        );
        browseResults = remaining.slice(
          localStart,
          localStart + retrieval.pageSize
        );
      } else {
        browseTotal = remaining.length;
        effectiveTotalPages = Math.max(
          1,
          Math.ceil(browseTotal / retrieval.pageSize)
        );
        effectivePage = Math.max(1, Math.min(page, effectiveTotalPages));
        const start = (effectivePage - 1) * retrieval.pageSize;
        browseResults = remaining.slice(start, start + retrieval.pageSize);
      }
    }

    const returnedIds = [
      ...curated.shelves.flatMap((s) => s.picks.map((p) => p.game.id)),
      ...browseResults.map((b) => b.game.id),
    ];
    const fullSummaries = await fetchFullSummariesByIds(returnedIds);
    const withFullSummary = <T extends { game: DiscoverResponse["browseResults"][number]["game"] }>(
      item: T
    ): T => {
      const full = fullSummaries.get(item.game.id);
      if (full === undefined || full === item.game.summary) return item;
      return { ...item, game: { ...item.game, summary: full } };
    };

    const response: DiscoverResponse = {
      shelves: curated.shelves.map((s) => ({
        ...s,
        picks: s.picks.map(withFullSummary),
      })),
      browseResults: browseResults.map(withFullSummary),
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

    const canCacheResponse =
      response.browseResults.length > 0 ||
      response.shelves.length > 0 ||
      response.meta.totalEligible === 0;
    if (canCacheResponse) {
      await setCachedDiscover(cacheKey, response, 24, isSharedCacheableView);
    }
    return response;
  })();

  inflightDiscoverRequests.set(cacheKey, work);
  try {
    return await work;
  } finally {
    inflightDiscoverRequests.delete(cacheKey);
  }
}
