import type { QueryOverrides } from "./ai/queryPlanner";
import {
  applyDeterministicFilters,
  deduplicateGames,
  isStandaloneDlc,
} from "./catalog/filters";
import { loadCatalogWithArtifacts } from "./catalog/loader";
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
  const { catalog, baseTitleKeys, dataSourceMode } =
    await loadCatalogWithArtifacts();
  const rawQ = (params.q ?? "").trim();
  const hideSlop = params.hideSlop ?? true;
  const limit = Math.max(1, Math.min(200, params.limit ?? 30));
  const offset = Math.max(0, params.offset ?? 0);
  const sort = params.sort ?? "quality";

  const preFiltered = deduplicateGames(
    catalog.filter((g) => {
      if (isStandaloneDlc(g)) return false;
      if (hideSlop && g.craftLegitimacyScore < 35) return false;
      return true;
    }),
    baseTitleKeys
  );

  let filtered: GameRecord[];
  if (rawQ) {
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
    filtered = scored.map((x) => x.game);
  } else {
    filtered = preFiltered;
    if (sort === "az") {
      filtered.sort((a, b) =>
        a.title.localeCompare(b.title, undefined, { sensitivity: "base" })
      );
    } else {
      filtered.sort((a, b) => b.effectiveQualityScore - a.effectiveQualityScore);
    }
  }

  const sliced = filtered.slice(offset, offset + limit);
  return {
    games: sliced,
    total: filtered.length,
    hasMore: offset + sliced.length < filtered.length,
    dataSourceMode,
  };
}

export async function retrieveAndRankCandidates(params: {
  library: LibraryEntry[];
  filters: DiscoverFilters;
  overrides?: QueryOverrides;
  sortBy?: SortOrder;
  page?: number;
  pageSize?: number;
  topK?: number;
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
}> {
  const {
    catalog,
    availableGenres,
    idfMap,
    baseTitleKeys,
    getVector,
    dataSourceMode,
  } = await loadCatalogWithArtifacts();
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

  const sortBy = params.sortBy ?? "recommended";
  const ordered = [...rankedAll];
  if (sortBy === "recommended" && activeQueryScores.size > 0) {
    ordered.sort((a, b) => {
      const qa = activeQueryScores.get(a.game.id) ?? 0;
      const qb = activeQueryScores.get(b.game.id) ?? 0;
      const tierDiff = Math.round(qb / 5) - Math.round(qa / 5);
      if (tierDiff !== 0) return tierDiff;
      return b.scores.composite - a.scores.composite;
    });
  } else if (
    sortBy === "recommended" &&
    effectiveFilters.mode === "new_releases"
  ) {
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

  const pageSize = Math.max(1, Math.min(100, params.pageSize ?? 48));
  const totalPages = Math.max(1, Math.ceil(ordered.length / pageSize));
  const page = Math.max(1, Math.min(params.page ?? 1, totalPages));
  const start = (page - 1) * pageSize;

  return {
    ranked: ordered.slice(start, start + pageSize),
    rankedAll: ordered,
    topForAi: ordered.slice(0, 35),
    totalEligible: effectiveEligible.length,
    availableGenres,
    page,
    pageSize,
    totalPages,
    coldStart,
    dataSourceMode,
  };
}
