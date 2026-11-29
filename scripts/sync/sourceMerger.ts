import { extractMechanicsFromText, normalizeText } from "../../src/lib/scoring";
import { sanitizeEnglishTags } from "../../src/lib/tags";
import type { GameRecord, SlopRisk, SwitchPerfTier } from "../../src/lib/types";
import { classifyEditionType, deriveCanonicalGameId } from "./antiSlop";
import type { NormalizedEshopItem } from "./sources/eshop";
import type { IgdbGameRaw, IgdbTimeToBeat } from "./sources/igdb";

export interface MergedGameCandidate {
  slug: string;
  canonicalGameId: string;
  editionType: ReturnType<typeof classifyEditionType>;
  title: string;
  normalizedTitle: string;
  alternativeNames: string[];
  applicationId: string | null;
  productCodeCore: string | null;
  igdbId: number | null;
  wikidataQid: string | null;
  wikipediaTitle: string | null;
  wikipediaUrl: string | null;
  igdbUrl: string | null;
  coverUrl: string | null;
  summary: string | null;

  targetConsole: "switch1" | "switch2" | "both";
  hasSwitch2Upgrade: boolean;
  ns2CompatibilityCode: number | null;
  firstReleaseYear: number | null;
  switchReleaseYear: number | null;
  regionsAvailable: Array<"US" | "EU" | "JP">;
  isDelisted: boolean;
  hasPhysical: boolean;
  physicalOnly: boolean;
  supportedLanguages: string[];
  supportsEnglish: boolean;
  hasDemo: boolean;
  isCloudVersion: boolean;
  includedInNso: boolean;

  lowestPriceUsdEquiv: number | null;
  lowestSaleUsdEquiv: number | null;
  bestDiscountPct: number;

  criticScore: number | null;
  criticCount: number;
  userScore: number | null;
  userCount: number;
  hltbMainH: number | null;
  hltbCompH: number | null;
  wikiPageviews30d: number;
  eshopPopularityRank: number | null;
  reportedSalesMillions: number | null;

  publisherName: string | null;
  genres: string[];
  themes: string[];
  keywords: string[];
  gameModes: string[];
  perspectives: string[];
  similarIgdbIds: number[];
  franchiseId: number | null;
  franchiseName: string | null;

  mechanicsTags: string[];
  difficultyTier: number | null;
  handHoldingLevel: number | null;
  switchPerfTier: SwitchPerfTier;
  postLaunchRedemption: boolean;
  postLaunchNote: string | null;
  slopRisk: SlopRisk;
  oneLineHook: string | null;
  enrichedAt?: Date | null;

  offers: GameRecord["offers"];
}

export function mergeRawSources(params: {
  igdbGames: IgdbGameRaw[];
  timeToBeats: Map<number, IgdbTimeToBeat>;
  eshopItems: NormalizedEshopItem[];
  wikiIndex: Map<
    string,
    { qid: string; enSlug: string | null; jaTitle: string | null; hasPhysical: boolean }
  >;
}): MergedGameCandidate[] {
  const byKey = new Map<string, MergedGameCandidate>();
  const slugCounts = new Map<string, number>();

  const makeUniqueSlug = (base: string) => {
    const clean =
      normalizeText(base)
        .replace(/\s+/g, "-")
        .slice(0, 72) || "switch-title";
    const count = slugCounts.get(clean) ?? 0;
    slugCounts.set(clean, count + 1);
    return count === 0 ? clean : `${clean}-${count}`;
  };

  for (const ig of params.igdbGames) {
    const norm = normalizeText(ig.name);
    if (!norm) continue;
    const ttb = params.timeToBeats.get(ig.id);
    const firstYear = ig.first_release_date
      ? new Date(ig.first_release_date * 1000).getUTCFullYear()
      : null;
    const switchYears = (ig.release_dates ?? [])
      .filter((r) => r.platform === 130 && typeof r.y === "number")
      .map((r) => r.y as number);
    const switchYear = switchYears.length > 0 ? Math.min(...switchYears) : firstYear;
    const wiki = params.wikiIndex.get(norm);

    const record: MergedGameCandidate = {
      slug: ig.slug || makeUniqueSlug(ig.name),
      canonicalGameId: deriveCanonicalGameId({ title: ig.name, igdbId: ig.id }),
      editionType: classifyEditionType(ig.name),
      title: ig.name,
      normalizedTitle: norm,
      alternativeNames: (ig.alternative_names ?? []).map((a) => a.name),
      applicationId: null,
      productCodeCore: null,
      igdbId: ig.id,
      wikidataQid: wiki?.qid ?? null,
      wikipediaTitle: wiki?.enSlug ?? null,
      wikipediaUrl: wiki?.enSlug
        ? `https://en.wikipedia.org/wiki/${encodeURIComponent(wiki.enSlug)}`
        : null,
      igdbUrl: `https://www.igdb.com/games/${ig.slug}`,
      coverUrl: ig.cover?.image_id
        ? `https://images.igdb.com/igdb/image/upload/t_cover_big/${ig.cover.image_id}.jpg`
        : null,
      summary: ig.summary ?? null,
      targetConsole: "switch1",
      hasSwitch2Upgrade: false,
      ns2CompatibilityCode: null,
      firstReleaseYear: firstYear,
      switchReleaseYear: switchYear,
      regionsAvailable: [],
      isDelisted: false,
      hasPhysical: wiki?.hasPhysical ?? false,
      physicalOnly: false,
      supportedLanguages: [],
      supportsEnglish: true,
      hasDemo: false,
      isCloudVersion: ig.name.toLowerCase().includes("cloud version"),
      includedInNso: false,
      lowestPriceUsdEquiv: null,
      lowestSaleUsdEquiv: null,
      bestDiscountPct: 0,
      criticScore: ig.aggregated_rating ? Number(ig.aggregated_rating.toFixed(1)) : null,
      criticCount: ig.aggregated_rating_count ?? 0,
      userScore: ig.rating ? Number(ig.rating.toFixed(1)) : null,
      userCount: ig.rating_count ?? 0,
      hltbMainH: ttb?.normally
        ? Number((ttb.normally / 3600).toFixed(1))
        : ttb?.hastily
          ? Number((ttb.hastily / 3600).toFixed(1))
          : null,
      hltbCompH: ttb?.completely ? Number((ttb.completely / 3600).toFixed(1)) : null,
      wikiPageviews30d: 0,
      eshopPopularityRank: null,
      reportedSalesMillions: null,
      publisherName: null,
      genres: sanitizeEnglishTags((ig.genres ?? []).map((x) => x.name)),
      themes: sanitizeEnglishTags((ig.themes ?? []).map((x) => x.name)),
      keywords: sanitizeEnglishTags(
        (ig.keywords ?? []).slice(0, 14).map((x) => x.name)
      ),
      gameModes: sanitizeEnglishTags((ig.game_modes ?? []).map((x) => x.name)),
      perspectives: sanitizeEnglishTags(
        (ig.player_perspectives ?? []).map((x) => x.name)
      ),
      similarIgdbIds: (ig.similar_games ?? []).slice(0, 12),
      franchiseId: ig.franchises?.[0]?.id ?? null,
      franchiseName: ig.franchises?.[0]?.name ?? null,
      mechanicsTags: [],
      difficultyTier: null,
      handHoldingLevel: null,
      switchPerfTier: ig.name.toLowerCase().includes("cloud version")
        ? "cloud"
        : "unknown",
      postLaunchRedemption: false,
      postLaunchNote: null,
      slopRisk: "none",
      oneLineHook: ig.summary ? ig.summary.split(".")[0]?.slice(0, 120) : null,
      offers: [],
    };
    byKey.set(norm, record);
  }

  const byAltName = new Map<string, MergedGameCandidate>();
  const byCodeCore = new Map<string, MergedGameCandidate>();
  for (const rec of byKey.values()) {
    for (const alt of rec.alternativeNames) {
      const n = normalizeText(alt);
      if (n) byAltName.set(n, rec);
    }
  }

  const jaToEnTitle = new Map<string, string>();
  for (const [enLabel, w] of params.wikiIndex.entries()) {
    if (w.jaTitle) {
      jaToEnTitle.set(normalizeText(w.jaTitle), enLabel);
    }
  }

  for (const item of params.eshopItems) {
    const normTitle = normalizeText(item.masterTitle || item.title);
    if (!normTitle) continue;

    const mappedEn = jaToEnTitle.get(normTitle);
    let target =
      (item.productCodeCore ? byCodeCore.get(item.productCodeCore) : undefined) ??
      byKey.get(normTitle) ??
      byAltName.get(normTitle) ??
      (mappedEn ? byKey.get(mappedEn) : undefined);

    if (!target) {
      const wiki = params.wikiIndex.get(mappedEn ?? normTitle);
      target = {
        slug: makeUniqueSlug(item.masterTitle || item.title),
        canonicalGameId: deriveCanonicalGameId({
          title: item.masterTitle || item.title,
          applicationId: item.applicationId,
          productCodeCore: item.productCodeCore,
        }),
        editionType: classifyEditionType(item.title, item.isDlc),
        title: item.masterTitle || item.title,
        normalizedTitle: normTitle,
        alternativeNames: item.title !== item.masterTitle ? [item.title] : [],
        applicationId: item.applicationId,
        productCodeCore: item.productCodeCore,
        igdbId: null,
        wikidataQid: wiki?.qid ?? null,
        wikipediaTitle: wiki?.enSlug ?? null,
        wikipediaUrl: wiki?.enSlug
          ? `https://en.wikipedia.org/wiki/${encodeURIComponent(wiki.enSlug)}`
          : null,
        igdbUrl: null,
        coverUrl: item.coverUrl,
        summary: item.excerpt,
        targetConsole: item.isSwitch2 ? "switch2" : item.hasSwitch2Upgrade ? "both" : "switch1",
        hasSwitch2Upgrade: item.hasSwitch2Upgrade,
        ns2CompatibilityCode: item.ns2CompatibilityCode,
        firstReleaseYear: item.releaseYear,
        switchReleaseYear: item.releaseYear,
        regionsAvailable: [],
        isDelisted: item.isDelisted,
        hasPhysical: item.hasPhysical || Boolean(wiki?.hasPhysical),
        physicalOnly: item.hasPhysical && !item.digitalVersion,
        supportedLanguages: [],
        supportsEnglish: item.supportsEnglish,
        hasDemo: item.hasDemo,
        isCloudVersion: item.title.toLowerCase().includes("cloud version"),
        includedInNso: false,
        lowestPriceUsdEquiv: null,
        lowestSaleUsdEquiv: null,
        bestDiscountPct: 0,
        criticScore: null,
        criticCount: 0,
        userScore: null,
        userCount: 0,
        hltbMainH: null,
        hltbCompH: null,
        wikiPageviews30d: 0,
        eshopPopularityRank: item.popularityRank,
        reportedSalesMillions: null,
        publisherName: item.publisher,
        genres: item.genres,
        themes: [],
        keywords: [],
        gameModes: [],
        perspectives: [],
        similarIgdbIds: [],
        franchiseId: null,
        franchiseName: null,
        mechanicsTags: [],
        difficultyTier: null,
        handHoldingLevel: null,
        switchPerfTier: item.title.toLowerCase().includes("cloud version")
          ? "cloud"
          : "unknown",
        postLaunchRedemption: false,
        postLaunchNote: null,
        slopRisk: "none",
        oneLineHook: item.excerpt ? item.excerpt.slice(0, 120) : null,
        offers: [],
      };
      byKey.set(normTitle, target);
    }

    if (!target.regionsAvailable.includes(item.region)) {
      target.regionsAvailable.push(item.region);
    }
    if (item.applicationId && !target.applicationId) {
      target.applicationId = item.applicationId;
      target.canonicalGameId = deriveCanonicalGameId({
        title: target.title,
        applicationId: item.applicationId,
        productCodeCore: item.productCodeCore ?? target.productCodeCore,
        igdbId: target.igdbId,
      });
    }
    if (item.productCodeCore && !target.productCodeCore) {
      target.productCodeCore = item.productCodeCore;
      byCodeCore.set(item.productCodeCore, target);
    }
    if (
      item.coverUrl &&
      (!target.coverUrl ||
        ((target.coverUrl.endsWith("/boxart") ||
          target.coverUrl.includes("/11_square_images/")) &&
          !item.coverUrl.endsWith("/boxart") &&
          !item.coverUrl.includes("/11_square_images/")))
    ) {
      target.coverUrl = item.coverUrl;
    }
    if (!target.publisherName && item.publisher) target.publisherName = item.publisher;
    if (!target.summary && item.excerpt) target.summary = item.excerpt;
    if (item.hasDemo) target.hasDemo = true;
    if (item.hasPhysical) target.hasPhysical = true;
    if (item.hasSwitch2Upgrade || (item.isSwitch2 && target.targetConsole === "switch1")) {
      target.hasSwitch2Upgrade = true;
      if (target.targetConsole === "switch1") target.targetConsole = "both";
    }
    if (!item.isSwitch2 && target.targetConsole === "switch2") {
      target.targetConsole = "both";
      target.hasSwitch2Upgrade = true;
    }
    if (
      item.releaseYear &&
      item.releaseYear <= 2027 &&
      (!target.switchReleaseYear || target.switchReleaseYear > 2027)
    ) {
      target.switchReleaseYear = item.releaseYear;
    }
    if (target.mechanicsTags.length === 0) {
      const inferred = extractMechanicsFromText(
        target.title,
        `${target.oneLineHook ?? ""} ${target.summary ?? ""}`
      );
      if (inferred.length > 0) target.mechanicsTags = inferred;
    }
    if (item.ns2CompatibilityCode != null) {
      target.ns2CompatibilityCode = item.ns2CompatibilityCode;
    }
    if (item.popularityRank != null) {
      target.eshopPopularityRank =
        target.eshopPopularityRank == null
          ? item.popularityRank
          : Math.min(target.eshopPopularityRank, item.popularityRank);
    }
    if (item.genres.length > 0 && target.genres.length === 0) {
      target.genres = sanitizeEnglishTags(item.genres);
    }
    if (item.supportedLanguages.length > 0) {
      const langSet = new Set([...target.supportedLanguages, ...item.supportedLanguages]);
      target.supportedLanguages = Array.from(langSet);
    }
    target.supportsEnglish =
      target.supportsEnglish ||
      item.supportsEnglish ||
      target.regionsAvailable.includes("US") ||
      (target.regionsAvailable.includes("EU") &&
        (item.supportedLanguages.length === 0 || item.supportsEnglish));

    if (item.priceUsdEquiv != null) {
      if (item.salePrice != null && item.regularPrice != null && item.salePrice < item.regularPrice) {
        target.lowestSaleUsdEquiv =
          target.lowestSaleUsdEquiv == null
            ? item.priceUsdEquiv
            : Math.min(target.lowestSaleUsdEquiv, item.priceUsdEquiv);
      } else {
        target.lowestPriceUsdEquiv =
          target.lowestPriceUsdEquiv == null
            ? item.priceUsdEquiv
            : Math.min(target.lowestPriceUsdEquiv, item.priceUsdEquiv);
      }
    }
    target.bestDiscountPct = Math.max(target.bestDiscountPct, item.discountPct);

    const existingOfferIdx = target.offers.findIndex((o) => o.region === item.region);
    const offerPayload = {
      region: item.region,
      nsuid: item.nsuid,
      productCode: item.productCode,
      salesStatus: item.isDelisted ? "delisted" : "onsale",
      currency: item.currency,
      regularPrice: item.regularPrice,
      salePrice: item.salePrice,
      priceUsdEquiv: item.priceUsdEquiv,
      discountPct: item.discountPct,
      hasDemo: item.hasDemo,
      eshopUrl: item.eshopUrl,
    };
    if (existingOfferIdx >= 0) {
      target.offers[existingOfferIdx] = offerPayload;
    } else {
      target.offers.push(offerPayload);
    }
  }

  return Array.from(byKey.values());
}
