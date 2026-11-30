import { describe, expect, it } from "vitest";
import { getSeedCatalog } from "./testCatalog";
import { buildIdfMap, toTfIdfVector } from "../ranking/text";
import {
  classifyReleaseOrigin,
  computeBayesianAndEffectiveQuality,
  computeCraftLegitimacyScore,
  computeHiddenGemScores,
  computePublisherLegitimacyEB,
  detectCloneRisk,
  detectDiscountSpam,
  isEstablishedPublisher,
  rankCandidatesWithMMR,
  serializeFactPackets,
  wilsonLowerBound,
} from "../scoring";
import type { DiscoverFilters, LibraryEntry } from "../types";

const BASE_FILTERS: DiscoverFilters = {
  consoleTarget: "switch1",
  mode: "balanced",
  hideSlop: true,
  originFilter: "modern_and_remasters",
  scaleFilter: "any",
  regionFilter: "ALL",
  requireEnglish: false,
  formatFilter: "any",
  requireDemo: false,
  hideCloud: true,
  excludeSameFranchise: false,
  onSaleOnly: false,
  maxPriceUsd: null,
  maxHours: null,
  minScore: null,
  genre: null,
  coopOnly: false,
  modelTier: "deepseek-flash",
};

describe("Mathematical Scoring & Anti-Slop Suite", () => {
  it("Bayesian shrinkage prevents tiny-sample 98/100 from beating well-reviewed 94/100", () => {
    const tiny = computeBayesianAndEffectiveQuality({
      criticScore: 98,
      criticCount: 1,
      userScore: null,
      userCount: 0,
      postLaunchRedemption: false,
    });
    const established = computeBayesianAndEffectiveQuality({
      criticScore: 94,
      criticCount: 60,
      userScore: 92,
      userCount: 200,
      postLaunchRedemption: false,
    });
    expect(established.bayesianScore).toBeGreaterThan(tiny.bayesianScore);
    expect(tiny.bayesianScore).toBeLessThan(80);
  });

  it("Post-launch redemption boosts No Man's Sky-style games without inflating unreviewed titles", () => {
    const redeemed = computeBayesianAndEffectiveQuality({
      criticScore: 71,
      criticCount: 54,
      userScore: 87,
      userCount: 240,
      postLaunchRedemption: true,
    });
    const unreviewed = computeBayesianAndEffectiveQuality({
      criticScore: null,
      criticCount: 0,
      userScore: null,
      userCount: 0,
      postLaunchRedemption: true,
    });
    expect(redeemed.effectiveQualityScore).toBeGreaterThan(redeemed.bayesianScore);
    expect(unreviewed.effectiveQualityScore).toBe(45);
  });

  it("Empirical Bayes publisher shrinkage protects 1-game indies and flags 80-title slop mills", () => {
    const concernedApe = computePublisherLegitimacyEB(1, 1);
    const slopMill = computePublisherLegitimacyEB(1, 80);
    expect(concernedApe.isSlopMill).toBe(false);
    expect(concernedApe.legitimacyEb).toBeGreaterThan(0.35);
    expect(slopMill.isSlopMill).toBe(true);
    expect(slopMill.legitimacyEb).toBeLessThan(0.05);
  });

  it("Wilson lower bound & discount-spam detector separate weekend indie sales from permanent 90%-off shovelware", () => {
    // 2-day flash sale (insufficient history) should not trigger 90-day spam via Wilson alone
    expect(wilsonLowerBound(2, 2, 1.96)).toBeLessThan(0.6);
    // 52 deep-sale days out of 60 triggers Wilson >= 0.60
    expect(wilsonLowerBound(52, 60, 1.96)).toBeGreaterThanOrEqual(0.6);

    // Real indie 75% off (Celeste/Slay the Spire) is NOT spam because it has real reviews
    expect(
      detectDiscountSpam({
        bestDiscountPct: 75,
        criticCount: 44,
        userCount: 230,
        wikiPageviews30d: 11000,
      })
    ).toBe(false);

    // Unreviewed 80% off title IS flagged on Day 1
    expect(
      detectDiscountSpam({
        bestDiscountPct: 80,
        criticCount: 0,
        userCount: 1,
        wikiPageviews30d: 0,
      })
    ).toBe(true);
  });

  it("Fake clone detector catches unreviewed knockoffs without flagging real Nintendo sequels", () => {
    const refs = [
      {
        title: "The Legend of Zelda: Breath of the Wild",
        publisherName: "Nintendo",
        franchiseId: 596,
      },
    ];
    const fakeClone = detectCloneRisk(
      {
        title: "The Legend of Zeldon: Breath of Wildcraft",
        publisherName: "SlopMill Games",
        franchiseId: null,
        criticCount: 0,
        wikiPageviews30d: 0,
      },
      refs
    );
    const realSequel = detectCloneRisk(
      {
        title: "The Legend of Zelda: Tears of the Kingdom",
        publisherName: "Nintendo",
        franchiseId: 596,
        criticCount: 112,
        wikiPageviews30d: 28000,
      },
      refs
    );
    expect(fakeClone.cloneRiskScore).toBeGreaterThanOrEqual(0.72);
    expect(realSequel.cloneRiskScore).toBe(0);
  });

  it("Craft legitimacy scores BOTW, Dying Light, and pixel indie Stardew Valley >85 while rejecting slop <35", () => {
    const catalog = getSeedCatalog();
    const bySlug = new Map(catalog.map((g) => [g.slug, g]));

    expect(bySlug.get("breath-of-the-wild")!.craftLegitimacyScore).toBeGreaterThan(85);
    expect(bySlug.get("stardew-valley")!.craftLegitimacyScore).toBeGreaterThan(85);
    expect(bySlug.get("dying-light-platinum-edition")!.craftLegitimacyScore).toBeGreaterThan(80);
    expect(bySlug.get("3d-air-hockey-slop")!.craftLegitimacyScore).toBeLessThan(35);
    expect(bySlug.get("legend-of-zelda-breath-clone-slop")!.craftLegitimacyScore).toBeLessThan(35);
  });

  it("Release origin distinguishes modern ports/remasters from barebones retro ROM reissues", () => {
    expect(
      classifyReleaseOrigin({
        firstReleaseYear: 2015,
        switchReleaseYear: 2021,
        criticCount: 28,
        title: "Dying Light: Platinum Edition",
      })
    ).toBe("modern_port_or_remaster");

    expect(
      classifyReleaseOrigin({
        firstReleaseYear: 1980,
        switchReleaseYear: 2021,
        criticCount: 2,
        title: "Arcade Archives PAC-MAN",
      })
    ).toBe("retro_reissue");
  });

  it("Hidden Gem index blocks unreviewed slop and boosts acclaimed lower-mindshare indies", () => {
    const gemMap = computeHiddenGemScores([
      {
        id: 1,
        effectiveQualityScore: 89,
        craftLegitimacyScore: 98,
        wikiPageviews30d: 40000,
        criticCount: 110,
        userCount: 450,
      },
      {
        id: 2,
        effectiveQualityScore: 87,
        craftLegitimacyScore: 76,
        wikiPageviews30d: 489,
        criticCount: 22,
        userCount: 40,
      },
      {
        id: 3,
        effectiveQualityScore: 45,
        craftLegitimacyScore: 10,
        wikiPageviews30d: 0,
        criticCount: 0,
        userCount: 0,
      },
      {
        id: 4,
        effectiveQualityScore: 73,
        craftLegitimacyScore: 70,
        wikiPageviews30d: 5000,
        criticCount: 30,
        userCount: 80,
      },
    ]);
    expect(gemMap.get(2)!).toBeGreaterThan(gemMap.get(1)!);
    expect(gemMap.get(2)!).toBeGreaterThan(gemMap.get(4)!);
    expect(gemMap.get(3)).toBe(-3);
  });

  it("Rocchio TF-IDF shifts toward Loved exploration tags, supports Cold-Start, and keeps Fact Packets under token budget", () => {
    const catalog = getSeedCatalog().filter((g) => g.craftLegitimacyScore >= 35);
    const botw = catalog.find((g) => g.slug === "breath-of-the-wild")!;
    const fe3h = catalog.find((g) => g.slug === "fire-emblem-three-houses")!;

    const library: LibraryEntry[] = [
      {
        gameId: botw.id,
        canonicalGameId: botw.canonicalGameId,
        title: botw.title,
        status: "loved",
      },
      {
        gameId: fe3h.id,
        canonicalGameId: fe3h.canonicalGameId,
        title: fe3h.title,
        status: "disliked",
      },
    ];
    const libMap = new Map([
      [botw.id, botw],
      [fe3h.id, fe3h],
    ]);

    const personalized = rankCandidatesWithMMR({
      catalogForIdf: catalog,
      candidates: catalog.filter((g) => g.id !== botw.id && g.id !== fe3h.id),
      library,
      libraryGamesMap: libMap,
      filters: BASE_FILTERS,
      topK: 35,
    });
    expect(personalized.coldStart).toBe(false);
    expect(personalized.ranked.length).toBeGreaterThan(10);

    // Compact Fact Packets stay well below 4,500 tokens
    const { packets, approxTokens } = serializeFactPackets(personalized.ranked, 14000);
    expect(packets.length).toBeGreaterThan(10);
    expect(approxTokens).toBeLessThan(4500);

    // Cold-Start fallback works cleanly with 0 library games
    const cold = rankCandidatesWithMMR({
      catalogForIdf: catalog,
      candidates: catalog,
      library: [],
      libraryGamesMap: new Map(),
      filters: BASE_FILTERS,
      topK: 20,
    });
    expect(cold.coldStart).toBe(true);
    expect(cold.ranked[0].scores.quality).toBeGreaterThan(70);
  });

  it("Precomputed IDF & vector cache produce identical rankings to direct computation", () => {
    const catalog = getSeedCatalog().filter((g) => g.craftLegitimacyScore >= 35);
    const idf = buildIdfMap(catalog);
    const vecCache = new Map<number, Map<string, number>>();
    const getVector = (g: (typeof catalog)[number]) => {
      const hit = vecCache.get(g.id);
      if (hit) return hit;
      const v = toTfIdfVector(g, idf);
      vecCache.set(g.id, v);
      return v;
    };

    const directCold = rankCandidatesWithMMR({
      catalogForIdf: catalog,
      candidates: catalog,
      library: [],
      libraryGamesMap: new Map(),
      filters: BASE_FILTERS,
      topK: 25,
    });
    const cachedCold = rankCandidatesWithMMR({
      catalogForIdf: catalog,
      candidates: catalog,
      library: [],
      libraryGamesMap: new Map(),
      filters: BASE_FILTERS,
      topK: 25,
      precomputedIdf: idf,
      getPrecomputedVector: getVector,
    });

    expect(cachedCold.ranked.map((r) => [r.game.id, r.scores.composite])).toEqual(
      directCold.ranked.map((r) => [r.game.id, r.scores.composite])
    );
  });

  it("avoids false slop, spam, and clone flags on unreviewed major, physical, or short-title releases", () => {
    expect(isEstablishedPublisher("SQUARE ENIX")).toBe(true);
    expect(isEstablishedPublisher("EA Originals")).toBe(true);
    expect(isEstablishedPublisher("Sea Games")).toBe(false);

    // Physical / major publisher deep sale without Wiki/IGDB reviews is not discount spam
    expect(
      detectDiscountSpam({
        bestDiscountPct: 90,
        criticCount: 0,
        userCount: 0,
        wikiPageviews30d: 0,
        hasPhysical: true,
        publisherName: "WB Games",
      })
    ).toBe(false);

    expect(
      detectDiscountSpam({
        bestDiscountPct: 80,
        criticCount: 0,
        userCount: 0,
        wikiPageviews30d: 0,
        hasPhysical: false,
        publisherName: "Electronic Arts",
      })
    ).toBe(false);

    // Distinct short titles never false-trigger fake clone risk
    const cloneRefs = [
      { title: "SnowRunner", publisherName: "Focus", franchiseId: null },
      { title: "GRIS", publisherName: "Devolver Digital", franchiseId: null },
      { title: "#DRIVE", publisherName: "Pixel Perfect Dude", franchiseId: null },
    ];
    expect(
      detectCloneRisk(
        {
          title: "Ghostrunner",
          publisherName: "505 Games",
          franchiseId: null,
          criticCount: 0,
          wikiPageviews30d: 0,
        },
        cloneRefs
      ).cloneRiskScore
    ).toBe(0);
    expect(
      detectCloneRisk(
        {
          title: "GRIME",
          publisherName: "Akupara Games",
          franchiseId: null,
          criticCount: 0,
          wikiPageviews30d: 0,
        },
        cloneRefs
      ).cloneRiskScore
    ).toBe(0);
    expect(
      detectCloneRisk(
        {
          title: "DAVE THE DIVER Nintendo Switch 2 Edition",
          publisherName: "Mintrocket",
          franchiseId: null,
          criticCount: 0,
          wikiPageviews30d: 0,
        },
        cloneRefs
      ).cloneRiskScore
    ).toBe(0);

    // Unreviewed SQUARE ENIX physical release passes hideSlop threshold (>= 35)
    const octopathScore = computeCraftLegitimacyScore({
      criticCount: 0,
      userCount: 0,
      wikiPageviews30d: 0,
      eshopPopularityRank: 301,
      hasPhysical: true,
      publisherName: "SQUARE ENIX",
      publisherLegitimacyEb: 0.08,
      isSlopMill: false,
      effectiveQualityScore: 45,
      isDiscountSpam: false,
      cloneRiskScore: 0,
      slopRisk: "none",
    });
    expect(octopathScore).toBeGreaterThanOrEqual(50);
  });
});
