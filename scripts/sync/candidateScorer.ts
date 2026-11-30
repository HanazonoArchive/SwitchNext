import { normalizeText } from "../../src/lib/scoring";
import type { GameRecord } from "../../src/lib/types";
import {
  buildPublisherLegitimacyMap,
  classifyReleaseOrigin,
  computeBayesianAndEffectiveQuality,
  computeCraftLegitimacyScore,
  computeHiddenGemScores,
  detectCloneRisk,
  detectDiscountSpam,
  inferProductionTier,
} from "./antiSlop";
import type { MergedGameCandidate } from "./sourceMerger";

export function scoreMergedCandidates(candidates: MergedGameCandidate[]): {
  games: GameRecord[];
  publishers: ReturnType<typeof buildPublisherLegitimacyMap>;
} {
  const spamFlags = new Map<string, boolean>();
  for (const c of candidates) {
    spamFlags.set(
      c.slug,
      detectDiscountSpam({
        bestDiscountPct: c.bestDiscountPct,
        criticCount: c.criticCount,
        userCount: c.userCount,
        wikiPageviews30d: c.wikiPageviews30d,
        hasPhysical: c.hasPhysical,
        publisherName: c.publisherName,
        eshopPopularityRank: c.eshopPopularityRank,
      })
    );
  }

  const pubMap = buildPublisherLegitimacyMap(
    candidates.map((c) => ({
      publisherName: c.publisherName,
      criticCount: c.criticCount,
      wikiPageviews30d: c.wikiPageviews30d,
      eshopPopularityRank: c.eshopPopularityRank,
      hasPhysical: c.hasPhysical,
      isDiscountSpam: spamFlags.get(c.slug) ?? false,
    }))
  );

  const topRefs = [...candidates]
    .sort(
      (a, b) =>
        b.wikiPageviews30d +
        b.criticCount * 300 -
        (a.wikiPageviews30d + a.criticCount * 300)
    )
    .slice(0, 250)
    .map((c) => ({
      title: c.title,
      publisherName: c.publisherName,
      franchiseId: c.franchiseId,
    }));

  const prelim: GameRecord[] = candidates.map((c, index) => {
    const isDiscountSpam = spamFlags.get(c.slug) ?? false;
    const normPub =
      normalizeText(c.publisherName?.trim() || "Unknown Publisher") || "unknown";
    const pubStats = pubMap.get(normPub) ?? {
      legitimacyEb: 0.3,
      isSlopMill: false,
    };

    const { bayesianScore, effectiveQualityScore } =
      computeBayesianAndEffectiveQuality({
        criticScore: c.criticScore,
        criticCount: c.criticCount,
        userScore: c.userScore,
        userCount: c.userCount,
        postLaunchRedemption: c.postLaunchRedemption,
      });

    const cloneCheck = detectCloneRisk(
      {
        title: c.title,
        publisherName: c.publisherName,
        franchiseId: c.franchiseId,
        criticCount: c.criticCount,
        wikiPageviews30d: c.wikiPageviews30d,
        hasPhysical: c.hasPhysical,
        eshopPopularityRank: c.eshopPopularityRank,
      },
      topRefs
    );

    const releaseOrigin = classifyReleaseOrigin({
      firstReleaseYear: c.firstReleaseYear,
      switchReleaseYear: c.switchReleaseYear,
      criticCount: c.criticCount,
      title: c.title,
      keywords: c.keywords,
    });

    const craftLegitimacyScore = computeCraftLegitimacyScore({
      criticCount: c.criticCount,
      userCount: c.userCount,
      wikiPageviews30d: c.wikiPageviews30d,
      eshopPopularityRank: c.eshopPopularityRank,
      hasPhysical: c.hasPhysical,
      publisherName: c.publisherName,
      publisherLegitimacyEb: pubStats.legitimacyEb,
      isSlopMill: pubStats.isSlopMill,
      effectiveQualityScore,
      isDiscountSpam,
      cloneRiskScore: cloneCheck.cloneRiskScore,
      slopRisk: c.slopRisk,
    });

    const productionTier = inferProductionTier({
      craftLegitimacyScore,
      releaseOrigin,
      criticCount: c.criticCount,
      wikiPageviews30d: c.wikiPageviews30d,
      publisherName: c.publisherName,
      genres: c.genres,
      reportedSalesMillions: c.reportedSalesMillions,
    });

    return {
      id: index + 1,
      canonicalGameId: c.canonicalGameId,
      editionType: c.editionType,
      slug: c.slug,
      title: c.title,
      normalizedTitle: c.normalizedTitle,
      alternativeNames: c.alternativeNames,
      igdbId: c.igdbId,
      wikidataQid: c.wikidataQid,
      wikipediaTitle: c.wikipediaTitle,
      wikipediaUrl: c.wikipediaUrl,
      igdbUrl: c.igdbUrl,
      coverUrl: c.coverUrl,
      summary: c.summary,
      targetConsole: c.targetConsole,
      hasSwitch2Upgrade: c.hasSwitch2Upgrade,
      ns2CompatibilityCode: c.ns2CompatibilityCode,
      firstReleaseYear: c.firstReleaseYear,
      switchReleaseYear: c.switchReleaseYear,
      regionsAvailable: c.regionsAvailable,
      isDelisted: c.isDelisted,
      hasPhysical: c.hasPhysical,
      physicalOnly: c.physicalOnly,
      supportedLanguages: c.supportedLanguages,
      supportsEnglish: c.supportsEnglish,
      hasDemo: c.hasDemo,
      isCloudVersion: c.isCloudVersion,
      includedInNso: c.includedInNso,
      lowestPriceUsdEquiv: c.lowestPriceUsdEquiv,
      lowestSaleUsdEquiv: c.lowestSaleUsdEquiv,
      bestDiscountPct: c.bestDiscountPct,
      criticScore: c.criticScore,
      criticCount: c.criticCount,
      userScore: c.userScore,
      userCount: c.userCount,
      bayesianScore,
      effectiveQualityScore,
      hltbMainH: c.hltbMainH,
      hltbCompH: c.hltbCompH,
      wikiPageviews30d: c.wikiPageviews30d,
      eshopPopularityRank: c.eshopPopularityRank,
      reportedSalesMillions: c.reportedSalesMillions,
      hiddenGemScore: 0,
      publisherName: c.publisherName,
      publisherLegitimacyEb: Number(pubStats.legitimacyEb.toFixed(3)),
      isSlopMill: pubStats.isSlopMill,
      productionTier,
      releaseOrigin,
      craftLegitimacyScore,
      isDiscountSpam,
      cloneRiskScore: cloneCheck.cloneRiskScore,
      cloneTargetTitle: cloneCheck.cloneTargetTitle,
      slopRisk: c.slopRisk,
      postLaunchRedemption: c.postLaunchRedemption,
      postLaunchNote: c.postLaunchNote,
      genres: c.genres,
      themes: c.themes,
      keywords: c.keywords,
      gameModes: c.gameModes,
      perspectives: c.perspectives,
      mechanicsTags: c.mechanicsTags,
      similarIgdbIds: c.similarIgdbIds,
      franchiseId: c.franchiseId,
      franchiseName: c.franchiseName,
      difficultyTier: c.difficultyTier,
      handHoldingLevel: c.handHoldingLevel,
      switchPerfTier: c.switchPerfTier,
      oneLineHook: c.oneLineHook,
      offers: c.offers,
    };
  });

  const gemMap = computeHiddenGemScores(prelim);
  for (const g of prelim) {
    g.hiddenGemScore = gemMap.get(g.id) ?? 0;
  }

  return { games: prelim, publishers: pubMap };
}
