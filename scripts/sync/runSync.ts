import { config } from "dotenv";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { and, isNotNull, notLike, sql } from "drizzle-orm";
import { getDb, isDatabaseConfigured } from "../../src/db/client";
import {
  discoverCache,
  gameEshopOffers,
  games,
  publishers,
  syncRuns,
} from "../../src/db/schema";
import {
  type MergedGameCandidate,
  mergeRawSources,
  runDeepSeekBatchAudit,
  scoreMergedCandidates,
} from "./enrichAndScore";
import { fetchDailyFxRates, fetchEuEshopCatalog, fetchJpEshopCatalog, fetchUsEshopCatalog } from "./sources/eshop";
import { sanitizeEnglishTags } from "../../src/lib/tags";
import { fetchIgdbCatalog } from "./sources/igdb";
import { fetchRawgSwitchCatalog } from "./sources/rawg";
import {
  fetchWikidataSwitchIndex,
  fetchWikipediaBatchDetails,
  fetchWikipediaStats,
} from "./sources/wiki";

config({ path: ".env.local" });
config({ path: ".env" });

function parseArgs() {
  const args = process.argv.slice(2);
  const limitArg = args.find((a) => a.startsWith("--limit="));
  const limit = limitArg ? Number(limitArg.split("=")[1]) : 2500;
  const exportSeed = args.includes("--export-seed");
  const skipDeepSeek = args.includes("--skip-deepseek");
  return { limit, exportSeed, skipDeepSeek };
}

async function main() {
  const { limit, exportSeed, skipDeepSeek } = parseArgs();
  console.log(`[Sync] Starting SwitchNext ingestion (limit=${limit})...`);

  const fx = await fetchDailyFxRates();
  const [igdbRes, usItems, euItems, jpItems, wikiIndex, rawgMap] = await Promise.all([
    fetchIgdbCatalog({ limit }),
    fetchUsEshopCatalog(fx, Math.max(limit, 7000)),
    fetchEuEshopCatalog(fx, Math.max(limit, 4000)),
    fetchJpEshopCatalog(fx, Math.min(limit, 1000)),
    fetchWikidataSwitchIndex(7500),
    fetchRawgSwitchCatalog(12),
  ]);

  console.log(
    `[Sync] Fetched IGDB=${igdbRes.games.length}, US=${usItems.length}, EU=${euItems.length}, JP=${jpItems.length}, Wiki=${wikiIndex.size}, RAWG=${rawgMap.size}`
  );

  const merged = mergeRawSources({
    igdbGames: igdbRes.games,
    timeToBeats: igdbRes.timeToBeats,
    eshopItems: [...usItems, ...euItems, ...jpItems],
    wikiIndex,
  });

  // Batch-enrich Wikipedia reviews (MC/OC/Famitsu), Infobox (original release year, genres, modes), and summaries
  const wikiSlugs = merged
    .map((m) => m.wikipediaTitle)
    .filter((t): t is string => Boolean(t))
    .slice(0, 400);
  const wikiBatch = await fetchWikipediaBatchDetails(wikiSlugs);

  for (const cand of merged) {
    if (cand.wikipediaTitle) {
      const slugKey = cand.wikipediaTitle.replace(/_/g, " ").toLowerCase();
      const details = wikiBatch.get(slugKey);
      if (details) {
        if (cand.criticScore == null && details.criticScore != null) {
          cand.criticScore = details.criticScore;
          cand.criticCount = Math.max(cand.criticCount, details.criticCount);
        }
        if (details.firstReleaseYear != null) {
          cand.firstReleaseYear =
            cand.firstReleaseYear == null
              ? details.firstReleaseYear
              : Math.min(cand.firstReleaseYear, details.firstReleaseYear);
        }
        if (cand.genres.length === 0 && details.genres.length > 0) {
          cand.genres = details.genres;
        }
        if (cand.gameModes.length === 0 && details.gameModes.length > 0) {
          cand.gameModes = details.gameModes;
        }
        if (details.summary) cand.summary = details.summary;
        cand.wikipediaUrl = details.url;
      }
    }

    // Optional RAWG enrichment if RAWG_API_KEY is set
    const rawg = rawgMap.get(cand.normalizedTitle);
    if (rawg) {
      if (cand.criticScore == null && rawg.metacritic != null) {
        cand.criticScore = rawg.metacritic;
        cand.criticCount = Math.max(cand.criticCount, 18);
      }
      if (cand.userScore == null && rawg.rating > 0 && rawg.ratings_count > 0) {
        cand.userScore = Number((rawg.rating * 20).toFixed(1));
        cand.userCount = rawg.ratings_count;
      }
      if (cand.hltbMainH == null && rawg.playtime > 0) {
        cand.hltbMainH = rawg.playtime;
      }
      if (cand.keywords.length === 0 && rawg.tags.length > 0) {
        cand.keywords = sanitizeEnglishTags(rawg.tags.map((t) => t.name)).slice(
          0,
          10
        );
      }
    }
  }

  // Enrich 30-day Wikipedia pageviews politely in small concurrent chunks
  const wikiViewTargets = merged.filter((m) => m.wikipediaTitle).slice(0, 150);
  for (let i = 0; i < wikiViewTargets.length; i += 10) {
    const chunk = wikiViewTargets.slice(i, i + 10);
    await Promise.all(
      chunk.map(async (cand) => {
        if (!cand.wikipediaTitle) return;
        const stats = await fetchWikipediaStats(cand.wikipediaTitle);
        cand.wikiPageviews30d = stats.pageviews30d;
        if (stats.url) cand.wikipediaUrl = stats.url;
        if (!cand.summary && stats.summary) cand.summary = stats.summary;
      })
    );
  }

  // Rehydrate cached AI enrichments from Postgres so repeat syncs don't re-spend tokens
  if (isDatabaseConfigured()) {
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
        if (hit.reportedSalesMillions != null) cand.reportedSalesMillions = hit.reportedSalesMillions;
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

  if (!skipDeepSeek) {
    await runDeepSeekBatchAudit(merged, 8);
  }

  const enrichedAtBySlug = new Map<string, Date>();
  for (const m of merged) {
    if (m.enrichedAt) enrichedAtBySlug.set(m.slug, m.enrichedAt);
  }

  const { games: scoredGames, publishers: pubMap } = scoreMergedCandidates(merged);
  console.log(`[Sync] Scored ${scoredGames.length} games across ${pubMap.size} publishers.`);

  if (exportSeed) {
    const outPath = resolve(process.cwd(), "src/data/live-snapshot.json");
    writeFileSync(outPath, JSON.stringify(scoredGames.slice(0, 120), null, 2), "utf8");
    console.log(`[Sync] Exported snapshot to ${outPath}`);
  }

  if (!isDatabaseConfigured()) {
    console.log("[Sync] DATABASE_URL not set; skipping Neon Postgres upsert.");
    return;
  }

  const db = getDb();
  const now = new Date();
  const pubIdMap = new Map<string, number>();

  const chunkArray = <T,>(items: T[], size: number): T[][] => {
    const chunks: T[][] = [];
    for (let i = 0; i < items.length; i += size) {
      chunks.push(items.slice(i, i + size));
    }
    return chunks;
  };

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

  // Batch upsert publishers
  const pubRows = Array.from(pubMap.values()).map((pub) => ({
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

  // Deduplicate games by slug before batch upsert
  const uniqueGamesBySlug = new Map<string, (typeof scoredGames)[number]>();
  for (const g of scoredGames) {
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
        enrichedAt: enrichedAtBySlug.get(g.slug) ?? null,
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
          regionsAvailable: sql`excluded.regions_available`,
          hasPhysical: sql`excluded.has_physical`,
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
          isDiscountSpam: sql`excluded.is_discount_spam`,
          mechanicsTags: sql`excluded.mechanics_tags`,
          postLaunchRedemption: sql`excluded.post_launch_redemption`,
          postLaunchNote: sql`excluded.post_launch_note`,
          slopRisk: sql`excluded.slop_risk`,
          oneLineHook: sql`excluded.one_line_hook`,
          enrichedAt: sql`coalesce(excluded.enriched_at, ${games.enrichedAt})`,
          updatedAt: now,
        },
      })
      .returning({ id: games.id, slug: games.slug });

    for (const row of upsertedGames) {
      gameIdBySlug.set(row.slug, row.id);
    }
  }

  // Batch upsert unique (gameId, region) eShop offers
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
          salesStatus: sql`excluded.sales_status`,
          salePrice: sql`excluded.sale_price`,
          priceUsdEquiv: sql`excluded.price_usd_equiv`,
          discountPct: sql`excluded.discount_pct`,
          hasDemo: sql`excluded.has_demo`,
          updatedAt: now,
        },
      });
  }

  await db.insert(syncRuns).values({
    source: "full-sync",
    cursorUpdatedAt: igdbRes.maxUpdatedAt,
    fxRatesJson: fx,
    itemsProcessed: scoredGames.length,
    warnings: [],
    finishedAt: new Date(),
  });

  // Invalidate stale discover snapshots while preserving long-lived plan/translation/dlc/fx caches
  await db
    .delete(discoverCache)
    .where(
      and(
        notLike(discoverCache.cacheKey, "plan:%"),
        notLike(discoverCache.cacheKey, "tr:%"),
        notLike(discoverCache.cacheKey, "dlc:%"),
        notLike(discoverCache.cacheKey, "fx:%")
      )
    );

  console.log("[Sync] Neon Postgres upsert complete.");
}

main().catch((err) => {
  console.error("[Sync] Fatal error:", err);
  process.exit(1);
});
