import { isActiveOnsaleOffer, resolveGamePricing } from "../../src/lib/pricing";
import { extractMechanicsFromText, normalizeText } from "../../src/lib/scoring";
import { sanitizeEnglishTags } from "../../src/lib/tags";
import type { GameRecord, SlopRisk, SwitchPerfTier } from "../../src/lib/types";
import { classifyEditionType, deriveCanonicalGameId } from "./antiSlop";
import { getReleaseYearCeiling } from "./dateBounds";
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

function normalizeAppIdKey(appId: string | null | undefined): string | null {
  const clean = appId?.trim().toLowerCase() ?? "";
  return clean.length >= 12 ? clean.slice(0, 12) : null;
}

function extractLatinTitleKey(title: string): string | null {
  if (!/[a-zA-Z]{3}/.test(title) || !/[\u3040-\u30ff\u3400-\u9fff]/.test(title)) {
    return null;
  }
  const withoutParens = title
    .replace(/\([^)]*[\u3040-\u30ff\u3400-\u9fff][^)]*\)|（[^）]*[\u3040-\u30ff\u3400-\u9fff][^）]*）/g, " ")
    .trim();
  const latinPrefixMatch = withoutParens.match(
    /^([A-Za-z0-9][A-Za-z0-9\s'’!?:.&,+-]*?)(?:\s*[—–\-|/:]*\s*[\u3040-\u30ff\u3400-\u9fff々〆ヵヶー・！：？\s]+)?$/
  );
  if (!latinPrefixMatch?.[1]) return null;
  const norm = normalizeText(latinPrefixMatch[1]);
  const words = norm.split(/\s+/).filter(Boolean);
  const alphaLen = norm.replace(/[^a-z0-9]/g, "").length;
  if (alphaLen < 4) return null;
  if (words.length === 1 && alphaLen < 7) return null;
  return norm;
}

function extractCoverAssetKey(coverUrl: string | null | undefined): string | null {
  if (!coverUrl) return null;
  try {
    const parsed = new URL(coverUrl);
    const lastSeg = parsed.pathname.split("/").filter(Boolean).pop()?.toLowerCase() ?? "";
    const stem = lastSeg.replace(/\.[a-z0-9]+$/, "");
    if (!stem || stem === "boxart" || stem === "hero" || stem.length < 10) {
      return null;
    }
    return `${parsed.hostname.toLowerCase()}:${stem}`;
  } catch {
    return null;
  }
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
  const uniqueRecords: MergedGameCandidate[] = [];
  const releaseYearCeiling = getReleaseYearCeiling();
  const byKey = new Map<string, MergedGameCandidate>();
  const byAppId = new Map<string, MergedGameCandidate>();
  const byAltName = new Map<string, MergedGameCandidate>();
  const byCodeCore = new Map<string, MergedGameCandidate>();
  const slugCounts = new Map<string, number>();
  const activeDigitalRecords = new WeakSet<MergedGameCandidate>();

  const registerRecordIndices = (
    rec: MergedGameCandidate,
    extraTitles: string[] = []
  ) => {
    if (rec.normalizedTitle && !byKey.has(rec.normalizedTitle)) {
      byKey.set(rec.normalizedTitle, rec);
    }
    const appKey = normalizeAppIdKey(rec.applicationId);
    if (appKey && !byAppId.has(appKey)) {
      byAppId.set(appKey, rec);
    }
    if (rec.productCodeCore) {
      const codeKey = rec.productCodeCore.toUpperCase();
      if (!byCodeCore.has(codeKey)) {
        byCodeCore.set(codeKey, rec);
      }
    }
    const ownLatin = extractLatinTitleKey(rec.title);
    if (ownLatin) byAltName.set(ownLatin, rec);
    for (const alt of rec.alternativeNames) {
      const n = normalizeText(alt);
      if (n) byAltName.set(n, rec);
      const altLatin = extractLatinTitleKey(alt);
      if (altLatin) byAltName.set(altLatin, rec);
    }
    for (const extra of extraTitles) {
      const n = normalizeText(extra);
      if (n) {
        if (!byKey.has(n)) byKey.set(n, rec);
        byAltName.set(n, rec);
      }
    }
  };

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
    uniqueRecords.push(record);
    registerRecordIndices(record);
  }

  const jaToEnTitle = new Map<string, string>();
  for (const [enLabel, w] of params.wikiIndex.entries()) {
    if (w.jaTitle) {
      jaToEnTitle.set(normalizeText(w.jaTitle), enLabel);
    }
  }

  const findConservativeJpFuzzyMatch = (
    item: NormalizedEshopItem,
    latinTitle: string | null
  ): MergedGameCandidate | undefined => {
    if (item.region !== "JP" || !item.supportsEnglish) return undefined;
    const normPub = normalizeText(item.publisher ?? "");
    const itemCoverKey = extractCoverAssetKey(item.coverUrl);
    const hasLatin = Boolean(latinTitle && latinTitle.length >= 4);
    if (!normPub || item.releaseYear == null || (!hasLatin && !itemCoverKey)) {
      return undefined;
    }

    const matches = uniqueRecords.filter((rec) => {
      if (!rec.regionsAvailable.includes("US") && !rec.regionsAvailable.includes("EU")) {
        return false;
      }
      const candPub = normalizeText(rec.publisherName ?? "");
      if (!candPub || candPub !== normPub) return false;

      const candYear = rec.switchReleaseYear ?? rec.firstReleaseYear;
      if (candYear == null || Math.abs(candYear - item.releaseYear!) > 1) {
        return false;
      }

      const candCoverKey = extractCoverAssetKey(rec.coverUrl);
      if (itemCoverKey && candCoverKey && itemCoverKey === candCoverKey) {
        return true;
      }

      if (hasLatin && latinTitle) {
        if (rec.normalizedTitle === latinTitle) return true;
        if (extractLatinTitleKey(rec.title) === latinTitle) return true;
        if (
          rec.alternativeNames.some((alt) => {
            const normAlt = normalizeText(alt);
            return normAlt === latinTitle || extractLatinTitleKey(alt) === latinTitle;
          })
        ) {
          return true;
        }
      }
      return false;
    });

    return matches.length === 1 ? matches[0] : undefined;
  };

  for (const item of params.eshopItems) {
    const rawMasterTitle = item.masterTitle || item.title;
    const normTitle = normalizeText(rawMasterTitle);
    if (!normTitle) continue;

    const appIdKey = normalizeAppIdKey(item.applicationId);
    const codeCoreKey = item.productCodeCore?.trim().toUpperCase() || null;
    const mappedEn = jaToEnTitle.get(normTitle);
    const latinTitle = extractLatinTitleKey(rawMasterTitle);

    const directLatinMatch =
      latinTitle && item.region === "JP" && item.supportsEnglish
        ? (() => {
            const cand = byKey.get(latinTitle) ?? byAltName.get(latinTitle);
            if (!cand) return undefined;
            const itemPub = normalizeText(item.publisher ?? "");
            const candPub = normalizeText(cand.publisherName ?? "");
            if (itemPub && candPub && itemPub !== candPub) return undefined;
            return cand;
          })()
        : undefined;

    let target =
      (appIdKey ? byAppId.get(appIdKey) : undefined) ??
      (codeCoreKey ? byCodeCore.get(codeCoreKey) : undefined) ??
      byKey.get(normTitle) ??
      byAltName.get(normTitle) ??
      (mappedEn ? byKey.get(mappedEn) : undefined) ??
      directLatinMatch ??
      findConservativeJpFuzzyMatch(item, latinTitle);

    if (!target) {
      const wiki = params.wikiIndex.get(mappedEn ?? latinTitle ?? normTitle);
      target = {
        slug: makeUniqueSlug(rawMasterTitle),
        canonicalGameId: deriveCanonicalGameId({
          title: rawMasterTitle,
          applicationId: item.applicationId,
          productCodeCore: codeCoreKey,
        }),
        editionType: classifyEditionType(item.title, item.isDlc),
        title: rawMasterTitle,
        normalizedTitle: normTitle,
        alternativeNames: item.title !== rawMasterTitle ? [item.title] : [],
        applicationId: item.applicationId,
        productCodeCore: codeCoreKey,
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
      uniqueRecords.push(target);
    }

    if (!target.regionsAvailable.includes(item.region)) {
      target.regionsAvailable.push(item.region);
    }
    if (
      rawMasterTitle &&
      normTitle !== target.normalizedTitle &&
      !target.alternativeNames.includes(rawMasterTitle)
    ) {
      target.alternativeNames.push(rawMasterTitle);
    }
    if (item.applicationId && !target.applicationId) {
      target.applicationId = item.applicationId;
    }
    if (codeCoreKey && !target.productCodeCore) {
      target.productCodeCore = codeCoreKey;
    }
    if (item.applicationId || codeCoreKey) {
      target.canonicalGameId = deriveCanonicalGameId({
        title: target.title,
        applicationId: target.applicationId,
        productCodeCore: target.productCodeCore,
        igdbId: target.igdbId,
      });
    }
    // Always register identifiers and aliases regardless of region arrival order
    registerRecordIndices(target, [
      rawMasterTitle,
      ...(latinTitle ? [latinTitle] : []),
    ]);
    if (appIdKey && !byAppId.has(appIdKey)) {
      byAppId.set(appIdKey, target);
    }
    if (codeCoreKey && !byCodeCore.has(codeCoreKey)) {
      byCodeCore.set(codeCoreKey, target);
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
      item.releaseYear <= releaseYearCeiling &&
      (!target.switchReleaseYear || target.switchReleaseYear > releaseYearCeiling)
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

    if (!item.isDelisted && item.digitalVersion) {
      activeDigitalRecords.add(target);
    }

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

  for (const rec of uniqueRecords) {
    if (rec.offers.length === 0) continue;

    const activeOffers = rec.offers.filter(isActiveOnsaleOffer);
    const hasActiveDigital = activeDigitalRecords.has(rec);
    const pricing = resolveGamePricing({
      offers: rec.offers,
      isDelisted: activeOffers.length === 0,
      hasPhysical: rec.hasPhysical,
      physicalOnly: rec.hasPhysical && !hasActiveDigital,
      lowestPriceUsdEquiv: null,
      lowestSaleUsdEquiv: null,
      bestDiscountPct: 0,
      isDiscountSpam: false,
      regionsAvailable: rec.regionsAvailable,
    });

    rec.isDelisted = pricing.isDelisted;
    rec.physicalOnly =
      rec.hasPhysical && !hasActiveDigital && pricing.pricedActiveOffers.length === 0;

    if (pricing.isDelisted || pricing.pricedActiveOffers.length === 0) {
      rec.lowestPriceUsdEquiv = null;
      rec.lowestSaleUsdEquiv = null;
      rec.bestDiscountPct = 0;
      continue;
    }

    const nonSaleUsdValues = pricing.pricedActiveOffers
      .filter((o) => o.discountPct <= 0 || o.salePrice == null)
      .map((o) => o.priceUsdEquiv!)
      .filter((v) => v >= 0);

    rec.lowestPriceUsdEquiv =
      nonSaleUsdValues.length > 0 ? Math.min(...nonSaleUsdValues) : null;

    if (pricing.cheapestOffer && pricing.cheapestOffer.discountPct > 0) {
      rec.lowestSaleUsdEquiv = pricing.effectivePriceUsd;
      rec.bestDiscountPct = pricing.effectiveDiscountPct;
    } else {
      rec.lowestSaleUsdEquiv = null;
      rec.bestDiscountPct = 0;
    }
  }

  return uniqueRecords;
}
