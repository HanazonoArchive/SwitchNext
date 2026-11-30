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
import { getEffectiveDiscountPct, getEffectivePriceUsd } from "./pricing";
import { rankCandidatesWithMMR } from "./ranking/mmrRanker";
import { collectWeightedTags, normalizeGenreAlias } from "./ranking/text";
import { ACRONYM_ALIASES, isAdvisoryPrompt, scoreGameQuery } from "./searchMatch";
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
      out.sort(
        (a, b) =>
          a.title.localeCompare(b.title, undefined, { sensitivity: "base" }) ||
          a.id - b.id
      );
    } else {
      out.sort(
        (a, b) => b.effectiveQualityScore - a.effectiveQualityScore || a.id - b.id
      );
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
      return (
        a.game.title.localeCompare(b.game.title, undefined, {
          sensitivity: "base",
        }) || a.game.id - b.game.id
      );
    }
    return (
      b.game.effectiveQualityScore - a.game.effectiveQualityScore ||
      a.game.id - b.game.id
    );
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
      return (
        b.scores.composite - a.scores.composite ||
        b.game.effectiveQualityScore - a.game.effectiveQualityScore ||
        a.game.id - b.game.id
      );
    });
  } else if (sortBy === "recommended" && mode === "new_releases") {
    ordered.sort((a, b) => {
      const yrA = a.game.switchReleaseYear ?? a.game.firstReleaseYear ?? 0;
      const yrB = b.game.switchReleaseYear ?? b.game.firstReleaseYear ?? 0;
      if (yrB !== yrA) return yrB - yrA;
      return (
        b.scores.composite - a.scores.composite ||
        b.game.effectiveQualityScore - a.game.effectiveQualityScore ||
        a.game.id - b.game.id
      );
    });
  } else if (sortBy !== "recommended") {
    const getEffPrice = (r: RankedGame) =>
      getEffectivePriceUsd(r.game) ?? 9999;
    ordered.sort((a, b) => {
      switch (sortBy) {
        case "top_rated":
          return (
            b.game.effectiveQualityScore - a.game.effectiveQualityScore ||
            a.game.id - b.game.id
          );
        case "hidden_gems":
          return (
            b.game.hiddenGemScore - a.game.hiddenGemScore ||
            b.game.effectiveQualityScore - a.game.effectiveQualityScore ||
            a.game.id - b.game.id
          );
        case "lowest_price":
          return (
            getEffPrice(a) - getEffPrice(b) ||
            b.game.effectiveQualityScore - a.game.effectiveQualityScore ||
            a.game.id - b.game.id
          );
        case "biggest_discount":
          return (
            getEffectiveDiscountPct(b.game) - getEffectiveDiscountPct(a.game) ||
            b.game.effectiveQualityScore - a.game.effectiveQualityScore ||
            a.game.id - b.game.id
          );
        case "shortest":
          return (
            (a.game.hltbMainH ?? 999) - (b.game.hltbMainH ?? 999) ||
            b.game.effectiveQualityScore - a.game.effectiveQualityScore ||
            a.game.id - b.game.id
          );
        case "newest":
          return (
            (b.game.switchReleaseYear ?? b.game.firstReleaseYear ?? 0) -
              (a.game.switchReleaseYear ?? a.game.firstReleaseYear ?? 0) ||
            b.game.effectiveQualityScore - a.game.effectiveQualityScore ||
            a.game.id - b.game.id
          );
        default:
          return 0;
      }
    });
  }
  return ordered;
}

function filterAdvisoryCandidatesInMemory(
  eligible: GameRecord[],
  overrides: QueryOverrides | undefined,
  referenceGames: GameRecord[]
): GameRecord[] {
  if (!overrides?.requireTasteMatch) return eligible;
  const avoidSet = new Set(
    (overrides.avoidTags ?? []).map((a) => normalizeGenreAlias(a)).filter(Boolean)
  );
  const genericSet = new Set(["action", "adventure", "indie"]);
  const refTags = referenceGames.flatMap((r) => [...r.mechanicsTags, ...r.genres]);
  const rawDesired = [
    ...(overrides.desiredTags ?? []),
    ...(overrides.desiredTags && overrides.desiredTags.length > 0 ? [] : refTags),
  ];
  const expandedDesired = rawDesired.map((d) => normalizeGenreAlias(d)).filter(Boolean);
  const specificDesired = expandedDesired.filter((d) => !genericSet.has(d));
  const requiredTags = specificDesired.length > 0 ? specificDesired : expandedDesired;
  const kwList = (overrides.boostKeywords ?? [])
    .map((k) => k.trim().toLowerCase())
    .filter((k) => k.length >= 3);

  const matched = eligible.filter((g) => {
    const tagSet = new Set<string>();
    for (const k of collectWeightedTags(g).keys()) tagSet.add(k.slice(2));
    for (const av of avoidSet) {
      if (tagSet.has(av)) return false;
    }
    if (requiredTags.length === 0 && kwList.length === 0) return true;
    const hay = `${g.title} ${g.oneLineHook ?? ""} ${g.summary ?? ""}`.toLowerCase();
    return (
      requiredTags.some((t) => tagSet.has(t) || hay.includes(t)) ||
      kwList.some((k) => hay.includes(k))
    );
  });

  return matched.length > 0 ? matched : eligible;
}

function findReferenceGamesInMemory(
  catalog: GameRecord[],
  referenceTitle: string | null | undefined
): GameRecord[] {
  const ref = (referenceTitle ?? "").trim().toLowerCase();
  if (ref.length < 2) return [];
  const compact = ref.replace(/[^a-z0-9]/g, "");
  const aliases = ACRONYM_ALIASES[compact] ?? [];
  const terms = [ref, ...aliases];
  return catalog
    .filter((g) => !isStandaloneDlc(g) && terms.some((t) => g.title.toLowerCase().includes(t)))
    .sort((a, b) => b.effectiveQualityScore - a.effectiveQualityScore)
    .slice(0, 2);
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
  needShelfPool?: boolean;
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
      avoidTags: params.overrides?.avoidTags,
      boostKeywords: params.overrides?.boostKeywords,
      referenceTitle: params.overrides?.referenceTitle,
      requireTasteMatch: params.overrides?.requireTasteMatch,
      excludeGameIds: params.excludeGameIds,
      excludeCanonicalIds: params.excludeCanonicalIds,
      needShelfPool: params.needShelfPool,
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

    if (advisory && filteredRes.eligible.length === 0) {
      cold = await retrieveColdCandidatesFromSql({
        filters: effectiveFilters,
        library: params.library,
        directSearchQuery: "",
        sortBy,
        page: requestedPage,
        pageSize,
        desiredTags: params.overrides?.desiredTags,
        avoidTags: params.overrides?.avoidTags,
        boostKeywords: params.overrides?.boostKeywords,
        referenceTitle: params.overrides?.referenceTitle,
        requireTasteMatch: false,
        excludeGameIds: params.excludeGameIds,
        excludeCanonicalIds: params.excludeCanonicalIds,
        needShelfPool: params.needShelfPool,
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

    // Preserve exact global SQL order on direct paginated slices so page N..N+1 never shifts or repeats.
    const preserveSqlOrder =
      !directSearchQuery || cold.sqlSliceOffset > 0;
    const { ranked: orderedBrowse, coldStart } = rankCandidatesWithMMR({
      catalogForIdf: [...combinedPool, ...cold.referenceGames],
      candidates: filteredRes.eligible,
      library: params.library,
      libraryGamesMap: filteredRes.libraryGamesMap,
      filters: effectiveFilters,
      desiredTags: params.overrides?.desiredTags,
      avoidTags: params.overrides?.avoidTags,
      boostKeywords: params.overrides?.boostKeywords,
      referenceGames: cold.referenceGames,
      queryScores: filteredRes.queryScores,
      topK: params.topK ?? Math.max(48, filteredRes.eligible.length),
      preserveInputOrder: preserveSqlOrder,
      skipMmrReorder: true,
    });

    const ordered = preserveSqlOrder
      ? orderedBrowse
      : sortRankedGames(
          orderedBrowse,
          sortBy,
          filteredRes.queryScores,
          effectiveFilters.mode
        );
    const topForAi = params.needShelfPool
      ? rankCandidatesWithMMR({
          catalogForIdf: [...combinedPool, ...cold.referenceGames],
          candidates: filteredRes.eligible,
          library: params.library,
          libraryGamesMap: filteredRes.libraryGamesMap,
          filters: effectiveFilters,
          desiredTags: params.overrides?.desiredTags,
          avoidTags: params.overrides?.avoidTags,
          boostKeywords: params.overrides?.boostKeywords,
          referenceGames: cold.referenceGames,
          queryScores: filteredRes.queryScores,
          topK: 175,
          preserveInputOrder: false,
          skipMmrReorder: false,
        }).ranked
      : ordered.slice(0, 175);

    const sqlTruncated =
      cold.sqlSliceOffset > 0 || cold.candidates.length >= cold.sqlCandidateLimit;
    const totalEligible =
      directSearchQuery && !sqlTruncated
        ? filteredRes.eligible.length
        : Math.max(filteredRes.eligible.length, cold.totalEligibleSql);
    const totalPages = Math.max(1, Math.ceil(totalEligible / pageSize));
    const page = Math.max(1, Math.min(requestedPage, totalPages));
    const localStart = Math.max(0, (page - 1) * pageSize - cold.sqlSliceOffset);

    return {
      ranked: ordered.slice(localStart, localStart + pageSize),
      rankedAll: ordered,
      topForAi,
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
  const referenceGamesInMemory = advisory
    ? findReferenceGamesInMemory(catalog, params.overrides?.referenceTitle)
    : [];
  const effectiveEligible = advisory
    ? filterAdvisoryCandidatesInMemory(
        resolvedFilter.eligible,
        params.overrides,
        referenceGamesInMemory
      )
    : resolvedFilter.eligible;

  const { ranked: rankedAll, coldStart } = rankCandidatesWithMMR({
    catalogForIdf: catalog,
    candidates: effectiveEligible,
    library: params.library,
    libraryGamesMap: resolvedFilter.libraryGamesMap,
    filters: effectiveFilters,
    desiredTags: params.overrides?.desiredTags,
    avoidTags: params.overrides?.avoidTags,
    boostKeywords: params.overrides?.boostKeywords,
    referenceGames: referenceGamesInMemory,
    queryScores: activeQueryScores,
    topK: params.topK ?? Math.max(48, effectiveEligible.length),
    precomputedIdf: idfMap,
    getPrecomputedVector: getVector,
    skipMmrReorder: true,
  });

  const ordered = sortRankedGames(
    rankedAll,
    sortBy,
    activeQueryScores,
    effectiveFilters.mode
  );
  const topForAi = params.needShelfPool
    ? rankCandidatesWithMMR({
        catalogForIdf: catalog,
        candidates: effectiveEligible,
        library: params.library,
        libraryGamesMap: resolvedFilter.libraryGamesMap,
        filters: effectiveFilters,
        desiredTags: params.overrides?.desiredTags,
        avoidTags: params.overrides?.avoidTags,
        boostKeywords: params.overrides?.boostKeywords,
        referenceGames: referenceGamesInMemory,
        queryScores: activeQueryScores,
        topK: 175,
        precomputedIdf: idfMap,
        getPrecomputedVector: getVector,
        skipMmrReorder: false,
      }).ranked
    : ordered.slice(0, 175);

  const totalPages = Math.max(1, Math.ceil(ordered.length / pageSize));
  const page = Math.max(1, Math.min(requestedPage, totalPages));
  const start = (page - 1) * pageSize;

  return {
    ranked: ordered.slice(start, start + pageSize),
    rankedAll: ordered,
    topForAi,
    totalEligible: effectiveEligible.length,
    availableGenres,
    page,
    pageSize,
    totalPages,
    coldStart,
    dataSourceMode,
  };
}
