import { asc } from "drizzle-orm";
import { getDb, isDatabaseConfigured } from "@/db/client";
import { gameEshopOffers, games, publishers } from "@/db/schema";
import { buildIdfMap, toTfIdfVector } from "../ranking/text";
import type { GameRecord } from "../types";
import { extractAvailableGenres, normalizeBaseTitleKey } from "./filters";

const CATALOG_CACHE_TTL_MS = 15 * 60_000;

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
 * Clears the in-process catalog cache (used after catalog syncs or cache invalidation).
 */
export function invalidateCatalogMemoryCache(): void {
  catalogMemoryCache = null;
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

async function fetchAndBuildCatalogArtifacts(): Promise<CatalogArtifacts> {
  const db = getDb();

  // Execute all 3 independent table reads concurrently to avoid sequential round-trips and large IN (...) lists.
  const [rows, offerRows, pubRows] = await Promise.all([
    db.select().from(games).orderBy(asc(games.id)),
    db.select().from(gameEshopOffers),
    db.select().from(publishers),
  ]);

  if (rows.length === 0) {
    return buildCatalogArtifacts([], "postgres");
  }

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

  return buildCatalogArtifacts(mapped, "postgres");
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
