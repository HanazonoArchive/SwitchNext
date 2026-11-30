import type { QueryOverrides } from "./ai/queryPlanner";
import {
  applyDeterministicFilters,
  deduplicateGames,
  isStandaloneDlc,
} from "./catalog/filters";
import {
  isCatalogMemoryCacheWarm,
  loadCatalogWithArtifacts,
} from "./catalog/loader";
import {
  retrieveColdCandidatesFromSql,
  searchColdGamesFromSql,
} from "./catalog/sqlFastPath";
import { rankCandidatesWithMMR } from "./ranking/mmrRanker";
import { isAdvisoryPrompt, scoreGameQuery } from "./searchMatch";
import type {
  DiscoverFilters,
  GameRecord,
  LibraryEntry,
  RankedGame,
  SortOrder,
} from "./types";

export { applyDeterministicFilters };

function rankAndSortSearchCandidates(
  candidates: GameRecord[],
  rawQ: string,
  hideSlop: boolean,
  sort: "az" | "quality",
  baseTitleKeys?: Map<number, string>
): GameRecord[] {
  const preFiltered = deduplicateGames(
    candidates.filter((g) => {
      if (isStandaloneDlc(g)) return false;
      if (hideSlop && g.craftLegitimacyScore < 35) return false;
      return true;
    }),
    baseTitleKeys
  );

  if (!rawQ) {
    const out = [...preFiltered];
    if (sort === "az") {
      out.sort((a, b) =>
        a.title.localeCompare(b.title, undefined, { sensitivity: "base" })
      );
    } else {
      out.sort((a, b) => b.effectiveQualityScore - a.effectiveQualityScore);
    }
    return out;
  }

  const scored = preFiltered
    .map((g) => ({ game: g, score: scoreGameQuery(g, rawQ) }))
    .filter((x) => x.score > 0);
  scored.sort((a, b) => {
    const tierDiff = Math.round(b.score) - Math.round(a.score);
    if (Math.abs(tierDiff) >= 6) return tierDiff;
    if (sort === "az") {
      return a.game.title.localeCompare(b.game.title, undefined, {
        sensitivity: "base",
      });
    }
    return b.game.effectiveQualityScore - a.game.effectiveQualityScore;
  });
  return scored.map((x) => x.game);
}

export async function searchGamesCatalog(params: {
  q?: string;
  hideSlop?: boolean;
  limit?: number;
  offset?: number;
  sort?: "az" | "quality";
}): Promise<{
  games: GameRecord[];
  total: number;
  hasMore: boolean;
  dataSourceMode: "postgres";
}> {
  const rawQ = (params.q ?? "").trim();
  const hideSlop = params.hideSlop ?? true;
  const limit = Math.max(1, Math.min(200, params.limit ?? 30));
  const offset = Math.max(0, params.offset ?? 0);
  const sort = params.sort ?? "quality";

  if (process.env.NODE_ENV !== "test" && !isCatalogMemoryCacheWarm()) {
    const cold = await searchColdGamesFromSql({
      q: rawQ,
      hideSlop,
      limit,
      offset,
      sort,
    });
    const filtered = rankAndSortSearchCandidates(
      cold.candidates,
      rawQ,
      hideSlop,
      sort
    );
    const localOffset = Math.max(0, offset - cold.sqlOffset);
    const sliced = filtered.slice(localOffset, localOffset + limit);
    const total = rawQ
      ? filtered.length
      : Math.max(filtered.length, cold.totalEligibleSql);
    return {
      games: sliced,
      total,
      hasMore: offset + sliced.length < total,
      dataSourceMode: cold.dataSourceMode,
    };
  }

  const { catalog, baseTitleKeys, dataSourceMode } =
    await loadCatalogWithArtifacts();
  const filtered = rankAndSortSearchCandidates(
    catalog,
    rawQ,
    hideSlop,
    sort,
    baseTitleKeys
  );
  const sliced = filtered.slice(offset, offset + limit);
  return {
    games: sliced,
    total: filtered.length,
    hasMore: offset + sliced.length < filtered.length,
    dataSourceMode,
  };
}

function sortRankedGames(
  rankedAll: RankedGame[],
  sortBy: SortOrder,
  activeQueryScores: Map<number, number>,
  mode: DiscoverFilters["mode"]
): RankedGame[] {
  const ordered = [...rankedAll];
  if (sortBy === "recommended" && activeQueryScores.size > 0) {
    ordered.sort((a, b) => {
      const qa = activeQueryScores.get(a.game.id) ?? 0;
      const qb = activeQueryScores.get(b.game.id) ?? 0;
      const tierDiff = Math.round(qb / 5) - Math.round(qa / 5);
      if (tierDiff !== 0) return tierDiff;
      return b.scores.composite - a.scores.composite;
    });
  } else if (sortBy === "recommended" && mode === "new_releases") {
    ordered.sort((a, b) => {
      const yrA = a.game.switchReleaseYear ?? a.game.firstReleaseYear ?? 0;
      const yrB = b.game.switchReleaseYear ?? b.game.firstReleaseYear ?? 0;
      if (yrB !== yrA) return yrB - yrA;
      return b.scores.composite - a.scores.composite;
    });
  } else if (sortBy !== "recommended") {
    const getEffPrice = (r: RankedGame) =>
      r.game.lowestSaleUsdEquiv ?? r.game.lowestPriceUsdEquiv ?? 9999;
    ordered.sort((a, b) => {
      switch (sortBy) {
        case "top_rated":
          return b.game.effectiveQualityScore - a.game.effectiveQualityScore;
        case "hidden_gems":
          return b.game.hiddenGemScore - a.game.hiddenGemScore;
        case "lowest_price":
          return getEffPrice(a) - getEffPrice(b);
        case "biggest_discount":
          return b.game.bestDiscountPct - a.game.bestDiscountPct;
        case "shortest":
          return (a.game.hltbMainH ?? 999) - (b.game.hltbMainH ?? 999);
        case "newest":
          return (
            (b.game.switchReleaseYear ?? b.game.firstReleaseYear ?? 0) -
            (a.game.switchReleaseYear ?? a.game.firstReleaseYear ?? 0)
          );
        default:
          return 0;
      }
    });
  }
  return ordered;
}

export async function retrieveAndRankCandidates(params: {
  library: LibraryEntry[];
  filters: DiscoverFilters;
  overrides?: QueryOverrides;
  sortBy?: SortOrder;
  page?: number;
  pageSize?: number;
  topK?: number;
  excludeGameIds?: number[];
  excludeCanonicalIds?: string[];
}): Promise<{
  ranked: RankedGame[];
  rankedAll: RankedGame[];
  topForAi: RankedGame[];
  totalEligible: number;
  availableGenres: string[];
  page: number;
  pageSize: number;
  totalPages: number;
  coldStart: boolean;
  dataSourceMode: "postgres";
  isColdSqlSlice?: boolean;
  sqlSliceOffset?: number;
  excludedShelvesInSql?: boolean;
}> {
  const effectiveFilters: DiscoverFilters = {
    ...params.filters,
    maxHours: params.overrides?.maxHours ?? params.filters.maxHours,
    maxPriceUsd: params.overrides?.maxPriceUsd ?? params.filters.maxPriceUsd,
    requireEnglish:
      params.overrides?.requireEnglish ?? params.filters.requireEnglish,
    excludeSameFranchise:
      params.overrides?.excludeSameFranchise ?? params.filters.excludeSameFranchise,
    mode:
      params.overrides?.boostHiddenGems && params.filters.mode === "balanced"
        ? "hidden_gems"
        : params.filters.mode,
  };

  const rawPrompt = (effectiveFilters.prompt ?? "").trim();
  const advisory = rawPrompt ? isAdvisoryPrompt(rawPrompt) : false;
  const directSearchQuery = rawPrompt
    ? advisory
      ? (params.overrides?.searchKeywords ?? "").trim()
      : rawPrompt
    : "";

  const sortBy = params.sortBy ?? "recommended";
  const pageSize = Math.max(1, Math.min(100, params.pageSize ?? 48));
  const requestedPage = Math.max(1, params.page ?? 1);

  if (process.env.NODE_ENV !== "test" && !isCatalogMemoryCacheWarm()) {
    let cold = await retrieveColdCandidatesFromSql({
      filters: effectiveFilters,
      library: params.library,
      directSearchQuery,
      sortBy,
      page: requestedPage,
      pageSize,
      desiredTags: params.overrides?.desiredTags,
      excludeGameIds: params.excludeGameIds,
      excludeCanonicalIds: params.excludeCanonicalIds,
    });

    const combinedMap = new Map<number, GameRecord>();
    for (const g of [...cold.candidates, ...cold.libraryGames]) {
      combinedMap.set(g.id, g);
    }
    let combinedPool = Array.from(combinedMap.values());

    let filteredRes = applyDeterministicFilters(
      combinedPool,
      params.library,
      effectiveFilters,
      directSearchQuery
    );

    if (advisory && directSearchQuery && filteredRes.eligible.length === 0) {
      cold = await retrieveColdCandidatesFromSql({
        filters: effectiveFilters,
        library: params.library,
        directSearchQuery: "",
        sortBy,
        page: requestedPage,
        pageSize,
        desiredTags: params.overrides?.desiredTags,
        excludeGameIds: params.excludeGameIds,
        excludeCanonicalIds: params.excludeCanonicalIds,
      });
      combinedMap.clear();
      for (const g of [...cold.candidates, ...cold.libraryGames]) {
        combinedMap.set(g.id, g);
      }
      combinedPool = Array.from(combinedMap.values());
      filteredRes = applyDeterministicFilters(
        combinedPool,
        params.library,
        effectiveFilters,
        undefined
      );
    }

    const { ranked: rankedAll, coldStart } = rankCandidatesWithMMR({
      catalogForIdf: combinedPool,
      candidates: filteredRes.eligible,
      library: params.library,
      libraryGamesMap: filteredRes.libraryGamesMap,
      filters: effectiveFilters,
      desiredTags: params.overrides?.desiredTags,
      avoidTags: params.overrides?.avoidTags,
      topK: params.topK ?? Math.max(48, filteredRes.eligible.length),
    });

    const ordered = sortRankedGames(
      rankedAll,
      sortBy,
      filteredRes.queryScores,
      effectiveFilters.mode
    );
    const totalEligible = Math.max(filteredRes.eligible.length, cold.totalEligibleSql);
    const totalPages = Math.max(1, Math.ceil(totalEligible / pageSize));
    const page = Math.max(1, Math.min(requestedPage, totalPages));
    const localStart = Math.max(0, (page - 1) * pageSize - cold.sqlSliceOffset);

    return {
      ranked: ordered.slice(localStart, localStart + pageSize),
      rankedAll: ordered,
      topForAi: ordered.slice(0, 175),
      totalEligible,
      availableGenres: cold.availableGenres,
      page,
      pageSize,
      totalPages,
      coldStart,
      dataSourceMode: "postgres",
      isColdSqlSlice: true,
      sqlSliceOffset: cold.sqlSliceOffset,
      excludedShelvesInSql: cold.excludedShelvesInSql,
    };
  }

  const {
    catalog,
    availableGenres,
    idfMap,
    baseTitleKeys,
    getVector,
    dataSourceMode,
  } = await loadCatalogWithArtifacts();

  const { eligible, libraryGamesMap, queryScores } = applyDeterministicFilters(
    catalog,
    params.library,
    effectiveFilters,
    directSearchQuery,
    baseTitleKeys
  );

  const resolvedFilter =
    advisory && directSearchQuery && eligible.length === 0
      ? applyDeterministicFilters(
          catalog,
          params.library,
          effectiveFilters,
          undefined,
          baseTitleKeys
        )
      : { eligible, libraryGamesMap, queryScores };

  const activeQueryScores = resolvedFilter.queryScores;
  const effectiveEligible = resolvedFilter.eligible;

  const { ranked: rankedAll, coldStart } = rankCandidatesWithMMR({
    catalogForIdf: catalog,
    candidates: effectiveEligible,
    library: params.library,
    libraryGamesMap: resolvedFilter.libraryGamesMap,
    filters: effectiveFilters,
    desiredTags: params.overrides?.desiredTags,
    avoidTags: params.overrides?.avoidTags,
    topK: params.topK ?? Math.max(48, effectiveEligible.length),
    precomputedIdf: idfMap,
    getPrecomputedVector: getVector,
  });

  const ordered = sortRankedGames(
    rankedAll,
    sortBy,
    activeQueryScores,
    effectiveFilters.mode
  );

  const totalPages = Math.max(1, Math.ceil(ordered.length / pageSize));
  const page = Math.max(1, Math.min(requestedPage, totalPages));
  const start = (page - 1) * pageSize;

  return {
    ranked: ordered.slice(start, start + pageSize),
    rankedAll: ordered,
    topForAi: ordered.slice(0, 175),
    totalEligible: effectiveEligible.length,
    availableGenres,
    page,
    pageSize,
    totalPages,
    coldStart,
    dataSourceMode,
  };
}
