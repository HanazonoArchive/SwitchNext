import { asc, inArray } from "drizzle-orm";
import { getDb, isDatabaseConfigured } from "@/db/client";
import { gameEshopOffers, games, publishers } from "@/db/schema";
import type { QueryOverrides } from "./deepseek";
import { rankCandidatesWithMMR } from "./scoring";
import { isAdvisoryPrompt, scoreGameQuery } from "./searchMatch";
import { isEnglishTag } from "./tags";
import type {
  DiscoverFilters,
  GameRecord,
  LibraryEntry,
  RankedGame,
  SortOrder,
} from "./types";

const CATALOG_CACHE_TTL_MS = 60_000;
let catalogMemoryCache: {
  catalog: GameRecord[];
  loadedAt: number;
} | null = null;

async function loadCatalogFromDb(): Promise<{
  catalog: GameRecord[];
  dataSourceMode: "postgres";
}> {
  if (!isDatabaseConfigured()) {
    throw new Error(
      "DATABASE_URL is not configured. Configure Neon Postgres and run npm run sync."
    );
  }

  if (
    process.env.NODE_ENV !== "test" &&
    catalogMemoryCache &&
    Date.now() - catalogMemoryCache.loadedAt < CATALOG_CACHE_TTL_MS
  ) {
    return {
      catalog: catalogMemoryCache.catalog,
      dataSourceMode: "postgres",
    };
  }

  const db = getDb();
  const rows = await db
    .select()
    .from(games)
    .orderBy(asc(games.id));

  if (rows.length === 0) {
    return { catalog: [], dataSourceMode: "postgres" };
  }

    const gameIds = rows.map((r) => r.id);
    const offerRows = await db
      .select()
      .from(gameEshopOffers)
      .where(inArray(gameEshopOffers.gameId, gameIds));

    const pubRows = await db.select().from(publishers);
    const pubById = new Map(pubRows.map((p) => [p.id, p]));

    const offersByGame = new Map<number, GameRecord["offers"]>();
    for (const o of offerRows) {
      const list = offersByGame.get(o.gameId) ?? [];
      list.push({
        region: o.region as "US" | "EU" | "JP",
        nsuid: o.nsuid,
        productCode: o.productCode,
        salesStatus: o.salesStatus,
        currency: o.currency,
        regularPrice: o.regularPrice,
        salePrice: o.salePrice,
        priceUsdEquiv: o.priceUsdEquiv,
        discountPct: o.discountPct,
        hasDemo: o.hasDemo,
        eshopUrl: o.eshopUrl,
      });
      offersByGame.set(o.gameId, list);
    }

    const mapped: GameRecord[] = rows.map((r) => {
      const pub = r.publisherId ? pubById.get(r.publisherId) : undefined;
      return {
        id: r.id,
        canonicalGameId: r.canonicalGameId,
        editionType: r.editionType as GameRecord["editionType"],
        slug: r.slug,
        title: r.title,
        normalizedTitle: r.normalizedTitle,
        alternativeNames: r.alternativeNames,
        igdbId: r.igdbId,
        wikidataQid: r.wikidataQid,
        wikipediaTitle: r.wikipediaTitle,
        wikipediaUrl: r.wikipediaUrl,
        igdbUrl: r.igdbUrl,
        coverUrl: r.coverUrl,
        summary: r.summary,
        targetConsole: r.targetConsole as GameRecord["targetConsole"],
        hasSwitch2Upgrade: r.hasSwitch2Upgrade,
        ns2CompatibilityCode: r.ns2CompatibilityCode,
        firstReleaseYear: r.firstReleaseYear,
        switchReleaseYear: r.switchReleaseYear,
        regionsAvailable: r.regionsAvailable as GameRecord["regionsAvailable"],
        isDelisted: r.isDelisted,
        hasPhysical: r.hasPhysical,
        physicalOnly: r.physicalOnly,
        supportedLanguages: r.supportedLanguages,
        supportsEnglish: r.supportsEnglish,
        hasDemo: r.hasDemo,
        isCloudVersion: r.isCloudVersion,
        includedInNso: r.includedInNso,
        lowestPriceUsdEquiv: r.lowestPriceUsdEquiv,
        lowestSaleUsdEquiv: r.lowestSaleUsdEquiv,
        bestDiscountPct: r.bestDiscountPct,
        criticScore: r.criticScore,
        criticCount: r.criticCount,
        userScore: r.userScore,
        userCount: r.userCount,
        bayesianScore: r.bayesianScore,
        effectiveQualityScore: r.effectiveQualityScore,
        hltbMainH: r.hltbMainH,
        hltbCompH: r.hltbCompH,
        wikiPageviews30d: r.wikiPageviews30d,
        eshopPopularityRank: r.eshopPopularityRank,
        reportedSalesMillions: r.reportedSalesMillions,
        hiddenGemScore: r.hiddenGemScore,
        publisherName: r.publisherName,
        publisherLegitimacyEb: pub?.legitimacyEb,
        isSlopMill: pub?.isSlopMill,
        productionTier: r.productionTier as GameRecord["productionTier"],
        releaseOrigin: r.releaseOrigin as GameRecord["releaseOrigin"],
        craftLegitimacyScore: r.craftLegitimacyScore,
        isDiscountSpam: r.isDiscountSpam,
        cloneRiskScore: r.cloneRiskScore,
        cloneTargetTitle: r.cloneTargetTitle,
        slopRisk: r.slopRisk as GameRecord["slopRisk"],
        postLaunchRedemption: r.postLaunchRedemption,
        postLaunchNote: r.postLaunchNote,
        genres: r.genres,
        themes: r.themes,
        keywords: r.keywords,
        gameModes: r.gameModes,
        perspectives: r.perspectives,
        mechanicsTags: r.mechanicsTags,
        similarIgdbIds: r.similarIgdbIds,
        franchiseId: r.franchiseId,
        franchiseName: r.franchiseName,
        difficultyTier: r.difficultyTier,
        handHoldingLevel: r.handHoldingLevel,
        switchPerfTier: r.switchPerfTier as GameRecord["switchPerfTier"],
        oneLineHook: r.oneLineHook,
        offers: offersByGame.get(r.id) ?? [],
      };
    });

  if (process.env.NODE_ENV !== "test") {
    catalogMemoryCache = { catalog: mapped, loadedAt: Date.now() };
  }

  return { catalog: mapped, dataSourceMode: "postgres" };
}

function deduplicateGames(records: GameRecord[]): GameRecord[] {
  const dedupedMap = new Map<string, GameRecord>();
  const titleKeyToKey = new Map<string, string>();
  for (const g of records) {
    const titleKey = normalizeBaseTitleKey(g.title);
    const existingKey =
      (dedupedMap.has(g.canonicalGameId) ? g.canonicalGameId : null) ??
      (titleKey ? titleKeyToKey.get(titleKey) ?? null : null);

    if (!existingKey) {
      dedupedMap.set(g.canonicalGameId, g);
      if (titleKey) titleKeyToKey.set(titleKey, g.canonicalGameId);
    } else {
      const prev = dedupedMap.get(existingKey)!;
      if (candidatePriority(g) > candidatePriority(prev)) {
        dedupedMap.set(existingKey, g);
      }
    }
  }
  return Array.from(dedupedMap.values());
}

function isStandaloneDlc(g: GameRecord): boolean {
  if (g.editionType === "dlc") return true;
  return /(シーズンパス|追加パック|追加コンテンツ|エキスパンション|expansion pass|season pass|upgrade pack)/i.test(
    g.title
  );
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
  const { catalog, dataSourceMode } = await loadCatalogFromDb();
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
    })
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

function normalizeBaseTitleKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[™®©]/g, "")
    .replace(
      /\b(nintendo switch 2 edition|definitive edition|platinum edition|deluxe edition|complete edition|final cut|digital deluxe)\b/gi,
      ""
    )
    .replace(/(デジタルデラックスエディション|ダウンロード版デジタル豪華版)/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function candidatePriority(g: GameRecord): number {
  let score = g.effectiveQualityScore;
  if (g.editionType === "base") score += 25;
  if (g.supportsEnglish) score += 20;
  if (!g.isDelisted) score += 15;
  if (g.regionsAvailable.includes("US") || g.regionsAvailable.includes("EU")) {
    score += 10;
  }
  return score;
}

export function applyDeterministicFilters(
  catalog: GameRecord[],
  library: LibraryEntry[],
  filters: DiscoverFilters,
  directSearchQuery?: string
): {
  eligible: GameRecord[];
  libraryGamesMap: Map<number, GameRecord>;
  queryScores: Map<number, number>;
} {
  const excludedCanonicals = new Set(library.map((e) => e.canonicalGameId));
  const excludedGameIds = new Set(library.map((e) => e.gameId));
  const excludedTitleKeys = new Set(
    library.map((e) => normalizeBaseTitleKey(e.title)).filter(Boolean)
  );
  const byId = new Map(catalog.map((g) => [g.id, g]));
  const byCanonical = new Map(catalog.map((g) => [g.canonicalGameId, g]));
  const byTitleKey = new Map(
    catalog.map((g) => [normalizeBaseTitleKey(g.title), g])
  );
  const libraryGamesMap = new Map<number, GameRecord>();
  const queryScores = new Map<number, number>();
  const activeQuery = (directSearchQuery ?? "").trim();

  for (const entry of library) {
    const found =
      byId.get(entry.gameId) ??
      byCanonical.get(entry.canonicalGameId) ??
      byTitleKey.get(normalizeBaseTitleKey(entry.title));
    if (found) libraryGamesMap.set(entry.gameId, found);
  }

  const filtered = catalog.filter((g) => {
    if (isStandaloneDlc(g)) return false;

    const qScore = activeQuery ? scoreGameQuery(g, activeQuery) : 0;
    if (activeQuery && qScore <= 0) {
      return false;
    }
    if (activeQuery) {
      queryScores.set(g.id, qScore);
    }

    const baseKey = normalizeBaseTitleKey(g.title);
    const inLibrary =
      excludedGameIds.has(g.id) ||
      excludedCanonicals.has(g.canonicalGameId) ||
      Boolean(baseKey && excludedTitleKeys.has(baseKey));

    // Explicit direct ID/acronym/exact-title searches still surface owned matches
    if (inLibrary && !(activeQuery && qScore >= 84)) {
      return false;
    }

    // Console compatibility: Switch 1 users shouldn't see Switch 2 exclusives
    if (filters.consoleTarget === "switch1" && g.targetConsole === "switch2") {
      return false;
    }

    // Anti-slop default gate
    if (
      filters.hideSlop &&
      (g.craftLegitimacyScore < 35 || g.isDiscountSpam || g.cloneRiskScore >= 0.72)
    ) {
      return false;
    }

    // Origin filter
    if (
      filters.originFilter === "modern_and_remasters" &&
      g.releaseOrigin === "retro_reissue"
    ) {
      return false;
    }
    if (
      filters.originFilter === "originals_only" &&
      g.releaseOrigin !== "modern_original"
    ) {
      return false;
    }
    if (
      filters.originFilter === "remasters_only" &&
      g.releaseOrigin !== "modern_port_or_remaster"
    ) {
      return false;
    }
    if (
      filters.originFilter === "retro_only" &&
      g.releaseOrigin !== "retro_reissue"
    ) {
      return false;
    }

    // Production scale filter
    if (filters.scaleFilter === "aaa_only" && g.productionTier !== "aaa") {
      return false;
    }
    if (filters.scaleFilter === "aa_only" && g.productionTier !== "aa") {
      return false;
    }
    if (
      filters.scaleFilter === "aaa_aa" &&
      g.productionTier !== "aaa" &&
      g.productionTier !== "aa"
    ) {
      return false;
    }
    if (
      filters.scaleFilter === "indie_gems" &&
      g.productionTier !== "indie_craft"
    ) {
      return false;
    }

    // Region availability
    if (filters.regionFilter === "JP_EXCLUSIVE") {
      const isJpOnly =
        g.regionsAvailable.includes("JP") &&
        !g.regionsAvailable.includes("US") &&
        !g.regionsAvailable.includes("EU");
      if (!isJpOnly) return false;
    } else if (filters.regionFilter === "US_EU") {
      if (
        !g.regionsAvailable.includes("US") &&
        !g.regionsAvailable.includes("EU")
      ) {
        return false;
      }
    } else if (
      filters.regionFilter !== "ALL" &&
      !g.regionsAvailable.includes(filters.regionFilter)
    ) {
      return false;
    }

    if (filters.requireEnglish && !g.supportsEnglish) return false;

    // Physical / Digital / NSO / Delisted
    if (filters.formatFilter === "physical" && !g.hasPhysical) return false;
    if (filters.formatFilter === "physical_only" && !g.physicalOnly) return false;
    if (filters.formatFilter === "digital" && (g.physicalOnly || g.isDelisted)) {
      return false;
    }
    if (filters.formatFilter === "nso" && !g.includedInNso) return false;
    if (filters.formatFilter === "delisted" && !g.isDelisted) return false;

    if (filters.requireDemo && !g.hasDemo) return false;
    if (filters.hideCloud && g.isCloudVersion) return false;

    if (filters.onSaleOnly && (g.bestDiscountPct <= 0 || g.isDiscountSpam)) {
      return false;
    }

    if (filters.maxPriceUsd != null) {
      const effPrice = g.lowestSaleUsdEquiv ?? g.lowestPriceUsdEquiv;
      if (effPrice != null && effPrice > filters.maxPriceUsd) return false;
    }

    if (
      filters.maxHours != null &&
      g.hltbMainH != null &&
      g.hltbMainH > filters.maxHours
    ) {
      return false;
    }

    if (
      filters.minScore != null &&
      g.effectiveQualityScore < filters.minScore
    ) {
      return false;
    }

    const selectedGenres = (
      filters.genres && filters.genres.length > 0
        ? filters.genres
        : filters.genre
          ? [filters.genre]
          : []
    ).map((gn) => gn.toLowerCase());

    if (selectedGenres.length > 0) {
      const matchesAnyGenre = selectedGenres.some((targetGenre) => {
        const matchesRpgAlias =
          (targetGenre === "rpg" || targetGenre === "role-playing") &&
          g.genres.some((gn) => {
            const gl = gn.toLowerCase();
            return gl === "rpg" || gl.includes("role-playing");
          });
        const matchesDirect = g.genres.some(
          (gn) =>
            gn.toLowerCase() === targetGenre ||
            gn.toLowerCase().includes(targetGenre)
        );
        return matchesRpgAlias || matchesDirect;
      });
      if (!matchesAnyGenre) {
        return false;
      }
    }

    if (filters.coopOnly || filters.mode === "coop_party") {
      const hasCoop = g.gameModes.some((m) =>
        /co-op|co-operative|multiplayer/i.test(m)
      );
      if (!hasCoop) return false;
    }

    if (filters.mode === "free_demos" && !g.hasDemo) return false;
    if (filters.mode === "physical_editions" && !g.hasPhysical) return false;
    if (filters.mode === "top_rated" && g.effectiveQualityScore < 80) {
      return false;
    }
    if (filters.mode === "new_releases") {
      const releaseYr = g.switchReleaseYear ?? g.firstReleaseYear ?? 0;
      if (releaseYr < 2024) return false;
    }
    if (
      filters.mode === "switch2_picks" &&
      g.targetConsole !== "switch2" &&
      g.targetConsole !== "both" &&
      !g.hasSwitch2Upgrade
    ) {
      return false;
    }

    return true;
  });

  return { eligible: deduplicateGames(filtered), libraryGamesMap, queryScores };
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
  const { catalog, dataSourceMode } = await loadCatalogFromDb();
  const genreSet = new Set<string>();
  for (const item of catalog) {
    for (const rawGenre of item.genres) {
      const clean = rawGenre.trim();
      if (
        !clean ||
        !isEnglishTag(clean) ||
        clean === "Updates" ||
        clean === "Shop Shop" ||
        clean === "Application"
      ) {
        continue;
      }
      genreSet.add(clean === "Role-Playing" ? "RPG" : clean);
    }
  }
  const availableGenres = Array.from(genreSet).sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: "base" })
  );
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
    directSearchQuery
  );

  // If advisory searchKeywords was overly strict and yielded 0 matches, relax to desiredTags ranking
  const resolvedFilter =
    advisory && directSearchQuery && eligible.length === 0
      ? applyDeterministicFilters(catalog, params.library, effectiveFilters)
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
