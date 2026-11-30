import { and, desc, inArray, isNotNull, notLike, sql } from "drizzle-orm";
import { getDb, isDatabaseConfigured } from "../../src/db/client";
import {
  discoverCache,
  gameEshopOffers,
  games,
  publishers,
  syncRuns,
} from "../../src/db/schema";
import type { GameRecord } from "../../src/lib/types";
import type { buildPublisherLegitimacyMap } from "./antiSlop";
import type { MergedGameCandidate } from "./sourceMerger";
import type { FxRates } from "./sources/fx";

export interface RegionFetchCounts {
  US: number;
  EU: number;
  JP: number;
}

/**
 * Ensures all three regional eShop feeds returned healthy volumes (>= 50% of the
 * previous run and above minimum floors) before marking absent slugs as stale.
 */
export function isHealthyFullSyncRun(
  current: RegionFetchCounts,
  previous: RegionFetchCounts | null
): boolean {
  if (current.US <= 0 || current.EU <= 0 || current.JP <= 0) return false;
  if (current.US < 100 || current.EU < 100 || current.JP < 50) return false;
  if (!previous) return true;
  const regions: Array<keyof RegionFetchCounts> = ["US", "EU", "JP"];
  for (const r of regions) {
    if (previous[r] > 0 && current[r] < previous[r] * 0.5) {
      return false;
    }
  }
  return true;
}

/**
 * Returns IDs of active games whose slugs are no longer produced by the current
 * merge (e.g. old unmerged katakana duplicates), guarded by regional health checks.
 */
export function computeStaleGameIds(params: {
  existingRows: Array<{ id: number; slug: string; isStale?: boolean }>;
  producedSlugs: ReadonlySet<string>;
  currentRegionCounts: RegionFetchCounts;
  previousRegionCounts: RegionFetchCounts | null;
}): number[] {
  if (
    !isHealthyFullSyncRun(
      params.currentRegionCounts,
      params.previousRegionCounts
    )
  ) {
    return [];
  }
  return params.existingRows
    .filter((row) => !row.isStale && !params.producedSlugs.has(row.slug))
    .map((row) => row.id);
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

const toInt = (val: number | null | undefined): number | null => {
  if (val == null || !Number.isFinite(val)) return null;
  return Math.round(val);
};

const toSmallInt = (
  val: number | null | undefined,
  min = -32768,
  max = 32767
): number | null => {
  const n = toInt(val);
  if (n == null) return null;
  return Math.max(min, Math.min(max, n));
};

export async function preloadExistingEnrichments(
  merged: MergedGameCandidate[]
): Promise<void> {
  if (!isDatabaseConfigured()) return;
  try {
    const cachedRows = await getDb()
      .select({
        slug: games.slug,
        mechanicsTags: games.mechanicsTags,
        difficultyTier: games.difficultyTier,
        handHoldingLevel: games.handHoldingLevel,
        switchPerfTier: games.switchPerfTier,
        postLaunchRedemption: games.postLaunchRedemption,
        postLaunchNote: games.postLaunchNote,
        slopRisk: games.slopRisk,
        reportedSalesMillions: games.reportedSalesMillions,
        oneLineHook: games.oneLineHook,
        enrichedAt: games.enrichedAt,
      })
      .from(games)
      .where(isNotNull(games.enrichedAt));

    const cachedBySlug = new Map(cachedRows.map((r) => [r.slug, r]));
    let reusedCount = 0;
    for (const cand of merged) {
      const hit = cachedBySlug.get(cand.slug);
      if (!hit) continue;
      if (hit.mechanicsTags.length > 0) cand.mechanicsTags = hit.mechanicsTags;
      if (hit.difficultyTier != null) cand.difficultyTier = hit.difficultyTier;
      if (hit.handHoldingLevel != null) cand.handHoldingLevel = hit.handHoldingLevel;
      if (hit.switchPerfTier) {
        cand.switchPerfTier = hit.switchPerfTier as MergedGameCandidate["switchPerfTier"];
      }
      cand.postLaunchRedemption = hit.postLaunchRedemption;
      cand.postLaunchNote = hit.postLaunchNote;
      if (hit.slopRisk) cand.slopRisk = hit.slopRisk as MergedGameCandidate["slopRisk"];
      if (hit.reportedSalesMillions != null) {
        cand.reportedSalesMillions = hit.reportedSalesMillions;
      }
      if (hit.oneLineHook) cand.oneLineHook = hit.oneLineHook;
      cand.enrichedAt = hit.enrichedAt;
      reusedCount++;
    }
    if (reusedCount > 0) {
      console.log(`[Sync] Reused DB enrichment cache for ${reusedCount} games.`);
    }
  } catch {
    // Non-fatal cache preload miss
  }
}

export async function upsertSyncedCatalogToDb(params: {
  scoredGames: GameRecord[];
  pubMap: ReturnType<typeof buildPublisherLegitimacyMap>;
  enrichedAtBySlug: Map<string, Date>;
  cursorUpdatedAt: number | null;
  fx: FxRates;
  regionCounts?: RegionFetchCounts;
  isFullSync?: boolean;
}): Promise<void> {
  if (!isDatabaseConfigured()) {
    console.log("[Sync] DATABASE_URL not set; skipping Neon Postgres upsert.");
    return;
  }

  const db = getDb();
  const now = new Date();
  const pubIdMap = new Map<string, number>();

  const pubRows = Array.from(params.pubMap.values()).map((pub) => ({
    name: pub.name,
    normalizedName: pub.normalizedName,
    totalTitles: pub.totalTitles,
    validatedTitles: pub.validatedTitles,
    spamTitles: pub.spamTitles,
    legitimacyEb: pub.legitimacyEb,
    isSlopMill: pub.isSlopMill,
  }));

  for (const chunk of chunkArray(pubRows, 100)) {
    const upsertedPubs = await db
      .insert(publishers)
      .values(chunk)
      .onConflictDoUpdate({
        target: publishers.normalizedName,
        set: {
          totalTitles: sql`excluded.total_titles`,
          validatedTitles: sql`excluded.validated_titles`,
          spamTitles: sql`excluded.spam_titles`,
          legitimacyEb: sql`excluded.legitimacy_eb`,
          isSlopMill: sql`excluded.is_slop_mill`,
          updatedAt: now,
        },
      })
      .returning({
        id: publishers.id,
        normalizedName: publishers.normalizedName,
      });

    for (const row of upsertedPubs) {
      pubIdMap.set(row.normalizedName, row.id);
    }
  }

  const uniqueGamesBySlug = new Map<string, GameRecord>();
  for (const g of params.scoredGames) {
    if (!uniqueGamesBySlug.has(g.slug)) {
      uniqueGamesBySlug.set(g.slug, g);
    }
  }
  const uniqueGames = Array.from(uniqueGamesBySlug.values());
  const gameIdBySlug = new Map<string, number>();

  for (const chunk of chunkArray(uniqueGames, 50)) {
    const values = chunk.map((g) => {
      const pubKey = (g.publisherName ?? "unknown")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();
      return {
        canonicalGameId: g.canonicalGameId,
        editionType: g.editionType,
        slug: g.slug,
        title: g.title,
        normalizedTitle: g.normalizedTitle,
        alternativeNames: g.alternativeNames,
        igdbId: g.igdbId,
        wikidataQid: g.wikidataQid,
        wikipediaTitle: g.wikipediaTitle,
        wikipediaUrl: g.wikipediaUrl,
        igdbUrl: g.igdbUrl,
        coverUrl: g.coverUrl,
        summary: g.summary,
        targetConsole: g.targetConsole,
        hasSwitch2Upgrade: g.hasSwitch2Upgrade,
        ns2CompatibilityCode: toSmallInt(g.ns2CompatibilityCode),
        firstReleaseYear: toSmallInt(g.firstReleaseYear, 1970, 2100),
        switchReleaseYear: toSmallInt(g.switchReleaseYear, 2016, 2100),
        regionsAvailable: g.regionsAvailable,
        isDelisted: g.isDelisted,
        hasPhysical: g.hasPhysical,
        physicalOnly: g.physicalOnly,
        supportedLanguages: g.supportedLanguages,
        supportsEnglish: g.supportsEnglish,
        hasDemo: g.hasDemo,
        isCloudVersion: g.isCloudVersion,
        includedInNso: g.includedInNso,
        lowestPriceUsdEquiv: g.lowestPriceUsdEquiv,
        lowestSaleUsdEquiv: g.lowestSaleUsdEquiv,
        bestDiscountPct: toSmallInt(g.bestDiscountPct, 0, 100) ?? 0,
        criticScore: g.criticScore,
        criticCount: toInt(g.criticCount) ?? 0,
        userScore: g.userScore,
        userCount: toInt(g.userCount) ?? 0,
        bayesianScore: g.bayesianScore,
        effectiveQualityScore: g.effectiveQualityScore,
        hltbMainH: g.hltbMainH,
        hltbCompH: g.hltbCompH,
        wikiPageviews30d: toInt(g.wikiPageviews30d) ?? 0,
        eshopPopularityRank: toInt(g.eshopPopularityRank),
        reportedSalesMillions: g.reportedSalesMillions,
        hiddenGemScore: g.hiddenGemScore,
        publisherId: pubIdMap.get(pubKey) ?? null,
        publisherName: g.publisherName,
        productionTier: g.productionTier,
        releaseOrigin: g.releaseOrigin,
        craftLegitimacyScore: g.craftLegitimacyScore,
        isDiscountSpam: g.isDiscountSpam,
        cloneRiskScore: g.cloneRiskScore,
        cloneTargetTitle: g.cloneTargetTitle,
        slopRisk: g.slopRisk,
        postLaunchRedemption: g.postLaunchRedemption,
        postLaunchNote: g.postLaunchNote,
        genres: g.genres,
        themes: g.themes,
        keywords: g.keywords,
        gameModes: g.gameModes,
        perspectives: g.perspectives,
        mechanicsTags: g.mechanicsTags,
        similarIgdbIds: g.similarIgdbIds,
        franchiseId: toInt(g.franchiseId),
        franchiseName: g.franchiseName,
        difficultyTier: toSmallInt(g.difficultyTier, 1, 5),
        handHoldingLevel: toSmallInt(g.handHoldingLevel, 1, 5),
        switchPerfTier: g.switchPerfTier,
        oneLineHook: g.oneLineHook,
        isStale: false,
        enrichedAt: params.enrichedAtBySlug.get(g.slug) ?? null,
      };
    });

    const upsertedGames = await db
      .insert(games)
      .values(values)
      .onConflictDoUpdate({
        target: games.slug,
        set: {
          coverUrl: sql`coalesce(excluded.cover_url, ${games.coverUrl})`,
          summary: sql`coalesce(excluded.summary, ${games.summary})`,
          wikipediaUrl: sql`coalesce(excluded.wikipedia_url, ${games.wikipediaUrl})`,
          wikiPageviews30d: sql`excluded.wiki_pageviews_30d`,
          criticScore: sql`excluded.critic_score`,
          criticCount: sql`excluded.critic_count`,
          userScore: sql`excluded.user_score`,
          userCount: sql`excluded.user_count`,
          firstReleaseYear: sql`coalesce(excluded.first_release_year, ${games.firstReleaseYear})`,
          targetConsole: sql`excluded.target_console`,
          hasSwitch2Upgrade: sql`excluded.has_switch2_upgrade`,
          regionsAvailable: sql`excluded.regions_available`,
          isDelisted: sql`excluded.is_delisted`,
          hasPhysical: sql`excluded.has_physical`,
          physicalOnly: sql`excluded.physical_only`,
          hasDemo: sql`excluded.has_demo`,
          supportsEnglish: sql`excluded.supports_english`,
          lowestPriceUsdEquiv: sql`excluded.lowest_price_usd_equiv`,
          lowestSaleUsdEquiv: sql`excluded.lowest_sale_usd_equiv`,
          bestDiscountPct: sql`excluded.best_discount_pct`,
          bayesianScore: sql`excluded.bayesian_score`,
          effectiveQualityScore: sql`excluded.effective_quality_score`,
          craftLegitimacyScore: sql`excluded.craft_legitimacy_score`,
          productionTier: sql`excluded.production_tier`,
          releaseOrigin: sql`excluded.release_origin`,
          hiddenGemScore: sql`excluded.hidden_gem_score`,
          eshopPopularityRank: sql`coalesce(excluded.eshop_popularity_rank, ${games.eshopPopularityRank})`,
          isDiscountSpam: sql`excluded.is_discount_spam`,
          cloneRiskScore: sql`excluded.clone_risk_score`,
          cloneTargetTitle: sql`excluded.clone_target_title`,
          mechanicsTags: sql`excluded.mechanics_tags`,
          postLaunchRedemption: sql`excluded.post_launch_redemption`,
          postLaunchNote: sql`excluded.post_launch_note`,
          slopRisk: sql`excluded.slop_risk`,
          oneLineHook: sql`excluded.one_line_hook`,
          isStale: sql`excluded.is_stale`,
          enrichedAt: sql`coalesce(excluded.enriched_at, ${games.enrichedAt})`,
          updatedAt: now,
        },
      })
      .returning({ id: games.id, slug: games.slug });

    for (const row of upsertedGames) {
      gameIdBySlug.set(row.slug, row.id);
    }
  }

  const offerKeyMap = new Map<
    string,
    {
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
  >();

  for (const g of uniqueGames) {
    const gameId = gameIdBySlug.get(g.slug);
    if (!gameId) continue;
    for (const offer of g.offers) {
      offerKeyMap.set(`${gameId}:${offer.region}`, {
        gameId,
        region: offer.region,
        nsuid: offer.nsuid,
        productCode: offer.productCode,
        salesStatus: offer.salesStatus,
        currency: offer.currency,
        regularPrice: offer.regularPrice,
        salePrice: offer.salePrice,
        priceUsdEquiv: offer.priceUsdEquiv,
        discountPct: toSmallInt(offer.discountPct, 0, 100) ?? 0,
        hasDemo: offer.hasDemo,
        eshopUrl: offer.eshopUrl,
      });
    }
  }

  for (const chunk of chunkArray(Array.from(offerKeyMap.values()), 100)) {
    await db
      .insert(gameEshopOffers)
      .values(chunk)
      .onConflictDoUpdate({
        target: [gameEshopOffers.gameId, gameEshopOffers.region],
        set: {
          nsuid: sql`excluded.nsuid`,
          productCode: sql`excluded.product_code`,
          salesStatus: sql`excluded.sales_status`,
          currency: sql`excluded.currency`,
          regularPrice: sql`excluded.regular_price`,
          salePrice: sql`excluded.sale_price`,
          priceUsdEquiv: sql`excluded.price_usd_equiv`,
          discountPct: sql`excluded.discount_pct`,
          hasDemo: sql`excluded.has_demo`,
          eshopUrl: sql`excluded.eshop_url`,
          updatedAt: now,
        },
      });
  }

  let recordedRegionCounts: RegionFetchCounts | null = null;
  if (params.isFullSync !== false && params.regionCounts) {
    const prevRunRows = await db
      .select({ regionCountsJson: syncRuns.regionCountsJson })
      .from(syncRuns)
      .where(isNotNull(syncRuns.regionCountsJson))
      .orderBy(desc(syncRuns.id))
      .limit(1);
    const rawPrev = prevRunRows[0]?.regionCountsJson as
      | Partial<RegionFetchCounts>
      | null
      | undefined;
    const previousRegionCounts =
      rawPrev &&
      typeof rawPrev.US === "number" &&
      typeof rawPrev.EU === "number" &&
      typeof rawPrev.JP === "number"
        ? { US: rawPrev.US, EU: rawPrev.EU, JP: rawPrev.JP }
        : null;

    if (isHealthyFullSyncRun(params.regionCounts, previousRegionCounts)) {
      recordedRegionCounts = params.regionCounts;
      const existingRows = await db
        .select({ id: games.id, slug: games.slug, isStale: games.isStale })
        .from(games);
      const staleIds = computeStaleGameIds({
        existingRows,
        producedSlugs: new Set(uniqueGamesBySlug.keys()),
        currentRegionCounts: params.regionCounts,
        previousRegionCounts,
      });

      for (const staleChunk of chunkArray(staleIds, 500)) {
        await db
          .update(games)
          .set({ isStale: true, updatedAt: now })
          .where(inArray(games.id, staleChunk));
        await db
          .delete(gameEshopOffers)
          .where(inArray(gameEshopOffers.gameId, staleChunk));
      }
      if (staleIds.length > 0) {
        console.log(
          `[Sync] Marked ${staleIds.length} stale game rows and pruned their eShop offers.`
        );
      }

      const syncedGameIds = Array.from(new Set(gameIdBySlug.values()));
      const staleOfferIds: number[] = [];
      for (const idChunk of chunkArray(syncedGameIds, 500)) {
        const existingOffers = await db
          .select({
            id: gameEshopOffers.id,
            gameId: gameEshopOffers.gameId,
            region: gameEshopOffers.region,
          })
          .from(gameEshopOffers)
          .where(inArray(gameEshopOffers.gameId, idChunk));
        for (const row of existingOffers) {
          if (!offerKeyMap.has(`${row.gameId}:${row.region}`)) {
            staleOfferIds.push(row.id);
          }
        }
      }
      for (const offerChunk of chunkArray(staleOfferIds, 500)) {
        await db
          .delete(gameEshopOffers)
          .where(inArray(gameEshopOffers.id, offerChunk));
      }
    } else {
      console.warn(
        "[Sync] Skipping stale cleanup because one or more regional counts dropped below safety threshold.",
        params.regionCounts
      );
    }
  }

  await db.insert(syncRuns).values({
    source: "full-sync",
    cursorUpdatedAt: params.cursorUpdatedAt,
    fxRatesJson: params.fx,
    regionCountsJson: recordedRegionCounts,
    itemsProcessed: params.scoredGames.length,
    warnings: [],
    finishedAt: new Date(),
  });

  await db
    .delete(discoverCache)
    .where(
      and(
        notLike(discoverCache.cacheKey, "plan:%"),
        notLike(discoverCache.cacheKey, "tr:%"),
        notLike(discoverCache.cacheKey, "dlc:%"),
        notLike(discoverCache.cacheKey, "fx:%"),
        notLike(discoverCache.cacheKey, "cap:%")
      )
    );

  console.log("[Sync] Neon Postgres upsert complete.");
}
