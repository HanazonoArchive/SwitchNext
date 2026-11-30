import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import { getDb, isDatabaseConfigured } from "@/db/client";
import { gameEshopOffers, games, publishers } from "@/db/schema";
import { buildIdfMap, toTfIdfVector } from "../ranking/text";
import type { GameRecord } from "../types";
import { extractAvailableGenres, normalizeBaseTitleKey } from "./filters";

const CATALOG_CACHE_TTL_MS = 15 * 60_000;
const GAMES_BATCH_SIZE = 750;
const OFFERS_BATCH_SIZE = 3000;

export interface CatalogPublisherRow {
  id: number;
  legitimacyEb: number;
  isSlopMill: boolean;
}

export interface CatalogOfferRow {
  id: number;
  gameId: number;
  region: string;
  nsuid: string | null;
  productCode: string | null;
  salesStatus: string;
  currency: string;
  regularPrice: number | null;
  salePrice: number | null;
  priceUsdEquiv: number | null;
  discountPct: number;
  hasDemo: boolean;
  eshopUrl: string | null;
}

export type CatalogGameRow = typeof games.$inferSelect extends infer T
  ? Omit<
      T,
      | "applicationId"
      | "productCodeCore"
      | "isStale"
      | "enrichedAt"
      | "updatedAt"
      | "searchTsv"
    >
  : never;

export const OFFER_CATALOG_PROJECTION = {
  id: gameEshopOffers.id,
  gameId: gameEshopOffers.gameId,
  region: gameEshopOffers.region,
  nsuid: gameEshopOffers.nsuid,
  productCode: gameEshopOffers.productCode,
  salesStatus: gameEshopOffers.salesStatus,
  currency: gameEshopOffers.currency,
  regularPrice: gameEshopOffers.regularPrice,
  salePrice: gameEshopOffers.salePrice,
  priceUsdEquiv: gameEshopOffers.priceUsdEquiv,
  discountPct: gameEshopOffers.discountPct,
  hasDemo: gameEshopOffers.hasDemo,
  eshopUrl: gameEshopOffers.eshopUrl,
};

export interface CatalogArtifacts {
  catalog: GameRecord[];
  availableGenres: string[];
  idfMap: Map<string, number>;
  baseTitleKeys: Map<number, string>;
  getVector: (g: GameRecord) => Map<string, number>;
  dataSourceMode: "postgres";
}

let catalogMemoryCache: {
  artifacts: CatalogArtifacts;
  loadedAt: number;
} | null = null;

let inflightCatalogLoad: Promise<CatalogArtifacts> | null = null;

/**
 * Returns whether the in-process catalog cache is currently populated and fresh.
 */
export function isCatalogMemoryCacheWarm(): boolean {
  return (
    process.env.NODE_ENV !== "test" &&
    catalogMemoryCache !== null &&
    Date.now() - catalogMemoryCache.loadedAt < CATALOG_CACHE_TTL_MS
  );
}

/**
 * Clears the in-process catalog cache (used after catalog syncs or cache invalidation).
 */
export function invalidateCatalogMemoryCache(): void {
  catalogMemoryCache = null;
}

export async function withTransientDbRetry<T>(
  operation: () => Promise<T>,
  retries = 2
): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await operation();
    } catch (err) {
      if (attempt >= retries || process.env.NODE_ENV === "test") {
        throw err;
      }
      attempt++;
      await new Promise((r) => setTimeout(r, attempt * 350));
    }
  }
}

function buildCatalogArtifacts(
  catalog: GameRecord[],
  dataSourceMode: "postgres"
): CatalogArtifacts {
  const idfMap = buildIdfMap(catalog);
  const availableGenres = extractAvailableGenres(catalog);
  const baseTitleKeys = new Map<number, string>();
  for (const g of catalog) {
    baseTitleKeys.set(g.id, normalizeBaseTitleKey(g.title));
  }

  const vectorCache = new Map<number, Map<string, number>>();
  const getVector = (g: GameRecord): Map<string, number> => {
    const hit = vectorCache.get(g.id);
    if (hit) return hit;
    const vec = toTfIdfVector(g, idfMap);
    vectorCache.set(g.id, vec);
    return vec;
  };

  return {
    catalog,
    availableGenres,
    idfMap,
    baseTitleKeys,
    getVector,
    dataSourceMode,
  };
}

export const GAME_CATALOG_PROJECTION = {
  id: games.id,
  canonicalGameId: games.canonicalGameId,
  editionType: games.editionType,
  slug: games.slug,
  title: games.title,
  normalizedTitle: games.normalizedTitle,
  alternativeNames: games.alternativeNames,
  igdbId: games.igdbId,
  wikidataQid: games.wikidataQid,
  wikipediaTitle: games.wikipediaTitle,
  wikipediaUrl: games.wikipediaUrl,
  igdbUrl: games.igdbUrl,
  coverUrl: games.coverUrl,
  summary: sql<string | null>`left(${games.summary}, 280)`,
  targetConsole: games.targetConsole,
  hasSwitch2Upgrade: games.hasSwitch2Upgrade,
  ns2CompatibilityCode: games.ns2CompatibilityCode,
  firstReleaseYear: games.firstReleaseYear,
  switchReleaseYear: games.switchReleaseYear,
  regionsAvailable: games.regionsAvailable,
  isDelisted: games.isDelisted,
  hasPhysical: games.hasPhysical,
  physicalOnly: games.physicalOnly,
  supportedLanguages: games.supportedLanguages,
  supportsEnglish: games.supportsEnglish,
  hasDemo: games.hasDemo,
  isCloudVersion: games.isCloudVersion,
  includedInNso: games.includedInNso,
  lowestPriceUsdEquiv: games.lowestPriceUsdEquiv,
  lowestSaleUsdEquiv: games.lowestSaleUsdEquiv,
  bestDiscountPct: games.bestDiscountPct,
  criticScore: games.criticScore,
  criticCount: games.criticCount,
  userScore: games.userScore,
  userCount: games.userCount,
  bayesianScore: games.bayesianScore,
  effectiveQualityScore: games.effectiveQualityScore,
  hltbMainH: games.hltbMainH,
  hltbCompH: games.hltbCompH,
  wikiPageviews30d: games.wikiPageviews30d,
  eshopPopularityRank: games.eshopPopularityRank,
  reportedSalesMillions: games.reportedSalesMillions,
  hiddenGemScore: games.hiddenGemScore,
  publisherId: games.publisherId,
  publisherName: games.publisherName,
  productionTier: games.productionTier,
  releaseOrigin: games.releaseOrigin,
  craftLegitimacyScore: games.craftLegitimacyScore,
  isDiscountSpam: games.isDiscountSpam,
  cloneRiskScore: games.cloneRiskScore,
  cloneTargetTitle: games.cloneTargetTitle,
  slopRisk: games.slopRisk,
  postLaunchRedemption: games.postLaunchRedemption,
  postLaunchNote: games.postLaunchNote,
  genres: games.genres,
  themes: games.themes,
  keywords: games.keywords,
  gameModes: games.gameModes,
  perspectives: games.perspectives,
  mechanicsTags: games.mechanicsTags,
  similarIgdbIds: games.similarIgdbIds,
  franchiseId: games.franchiseId,
  franchiseName: games.franchiseName,
  difficultyTier: games.difficultyTier,
  handHoldingLevel: games.handHoldingLevel,
  switchPerfTier: games.switchPerfTier,
  oneLineHook: games.oneLineHook,
};

async function fetchAndBuildCatalogArtifacts(): Promise<CatalogArtifacts> {
  const db = getDb();

  // Execute sequential keyset-chunked Neon HTTP reads so no response ever exceeds
  // Node undici HTTP/2 stream limits while keeping ~58 ms per-query RPC overhead.
  const pubRows = await withTransientDbRetry(() =>
    db
      .select({
        id: publishers.id,
        legitimacyEb: publishers.legitimacyEb,
        isSlopMill: publishers.isSlopMill,
      })
      .from(publishers)
  );

  const offerRows: CatalogOfferRow[] = [];
  let lastOfferId = 0;
  while (true) {
    const batch = await withTransientDbRetry(() =>
      db
        .select(OFFER_CATALOG_PROJECTION)
        .from(gameEshopOffers)
        .where(gt(gameEshopOffers.id, lastOfferId))
        .orderBy(asc(gameEshopOffers.id))
        .limit(OFFERS_BATCH_SIZE)
    );

    if (batch.length === 0) break;
    offerRows.push(...batch);
    if (batch.length < OFFERS_BATCH_SIZE) break;
    lastOfferId = batch[batch.length - 1].id;
  }

  // Keyset-paginate games without search_tsv and with capped preview summaries;
  // full summaries are hydrated cleanly on demand for the <= 65 returned page entries.
  const rows: CatalogGameRow[] = [];
  let lastId = 0;
  while (true) {
    const batch = await withTransientDbRetry(() =>
      db
        .select(GAME_CATALOG_PROJECTION)
        .from(games)
        .where(and(eq(games.isStale, false), gt(games.id, lastId)))
        .orderBy(asc(games.id))
        .limit(GAMES_BATCH_SIZE)
    );

    if (batch.length === 0) break;
    rows.push(...batch);
    if (batch.length < GAMES_BATCH_SIZE) break;
    lastId = batch[batch.length - 1].id;
  }

  if (rows.length === 0) {
    return buildCatalogArtifacts([], "postgres");
  }

  const mapped = mapRawRowsToGameRecords(rows, pubRows, offerRows);
  return buildCatalogArtifacts(mapped, "postgres");
}

/**
 * Combines raw game, publisher, and eShop offer rows into typed GameRecord objects.
 */
export function mapRawRowsToGameRecords(
  rows: CatalogGameRow[],
  pubRows: CatalogPublisherRow[],
  offerRows: CatalogOfferRow[]
): GameRecord[] {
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

  return rows.map((r) => {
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
      isUnrated: r.criticCount === 0 && r.userCount === 0,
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
}

/**
 * Hydrates full untruncated descriptions strictly for the small set of returned games
 * on the active page (~15-65 items) without bloating the full-catalog transfer.
 */
export async function fetchFullSummariesByIds(
  gameIds: number[]
): Promise<Map<number, string | null>> {
  const uniqueIds = Array.from(new Set(gameIds.filter((id) => id > 0))).slice(
    0,
    220
  );
  if (uniqueIds.length === 0 || !isDatabaseConfigured()) {
    return new Map();
  }

  try {
    const rows = await getDb()
      .select({ id: games.id, summary: games.summary })
      .from(games)
      .where(inArray(games.id, uniqueIds));
    return new Map(rows.map((r) => [r.id, r.summary]));
  } catch {
    return new Map();
  }
}

/**
 * Loads the Neon Postgres catalog along with precomputed ranking/filter artifacts,
 * coalescing concurrent cold-start queries into a single in-flight promise.
 */
export async function loadCatalogWithArtifacts(): Promise<CatalogArtifacts> {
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
    return catalogMemoryCache.artifacts;
  }

  if (process.env.NODE_ENV !== "test" && inflightCatalogLoad) {
    return inflightCatalogLoad;
  }

  const loadPromise = fetchAndBuildCatalogArtifacts().then((artifacts) => {
    if (process.env.NODE_ENV !== "test") {
      catalogMemoryCache = { artifacts, loadedAt: Date.now() };
    }
    return artifacts;
  });

  if (process.env.NODE_ENV !== "test") {
    inflightCatalogLoad = loadPromise.finally(() => {
      inflightCatalogLoad = null;
    });
    return inflightCatalogLoad;
  }

  return loadPromise;
}

export async function loadCatalogFromDb(): Promise<{
  catalog: GameRecord[];
  dataSourceMode: "postgres";
}> {
  const { catalog, dataSourceMode } = await loadCatalogWithArtifacts();
  return { catalog, dataSourceMode };
}
