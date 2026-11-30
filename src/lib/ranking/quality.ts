import type { ProductionTier, ReleaseOrigin, SlopRisk } from "../types";
import { jaroWinkler, normalizeText, softTokenJaccard, tokenizeNormalized } from "./text";

const BAYESIAN_PRIOR_M = 25;
const BAYESIAN_MEAN_C = 73;
const UNREVIEWED_PRIOR = 45;

const ESTABLISHED_PUBLISHERS = [
  "nintendo",
  "capcom",
  "square enix",
  "squaresoft",
  "bandai namco",
  "sega",
  "atlus",
  "ubisoft",
  "electronic arts",
  "warner bros",
  "wb games",
  "take-two",
  "konami",
  "activision",
  "bethesda",
  "microsoft",
  "xbox",
  "sony",
  "cd projekt",
  "team17",
  "devolver",
  "annapurna",
  "raw fury",
  "spike chunsoft",
  "koei tecmo",
  "marvelous",
  "falcom",
  "nis america",
  "nippon ichi",
  "arc system works",
  "thq nordic",
  "focus entertainment",
  "focus home",
  "humble games",
  "yacht club",
  "supergiant",
  "chucklefish",
  "akupara",
  "playism",
  "mintrocket",
  "dotemu",
  "frontier",
  "paradox",
  "larian",
  "505 games",
  "gearbox",
  "kadokawa",
  "fromsoftware",
  "level-5",
  "level5",
  "platinumgames",
  "cygames",
  "krafton",
  "kojima",
  "klei",
  "team cherry",
  "motion twin",
  "concernedape",
  "tinybuild",
  "daedalic",
  "headup",
  "nacon",
  "microids",
  "outright games",
  "wayforward",
  "inticreates",
  "inti creates",
  "xseed",
  "aksys",
  "idea factory",
  "compile heart",
  "snk",
  "taito",
  "atari",
] as const;

/**
 * Checks whether a publisher name belongs to an established retail/AA/AAA/indie house
 * so missing Wikipedia/IGDB data never falsely labels major catalogs as slop mills.
 */
export function isEstablishedPublisher(
  publisherName: string | null | undefined
): boolean {
  const pub = normalizeText(publisherName ?? "");
  if (!pub) return false;
  if (/\b(?:ea|2k)\b/.test(pub)) return true;
  return ESTABLISHED_PUBLISHERS.some(
    (token) => pub === token || pub.includes(token)
  );
}

/**
 * Beta-Binomial Empirical Bayes shrinkage estimator for publisher legitimacy.
 * Prior alpha0=1.5, beta0=3.5 protects small 1-title indies (e.g. ConcernedApe)
 * while heavily shrinking high-volume unreviewed shovelware mills toward 0.
 */
export function computePublisherLegitimacyEB(
  validatedTitles: number,
  totalTitles: number,
  alpha0 = 1.5,
  beta0 = 3.5
): { legitimacyEb: number; isSlopMill: boolean } {
  const safeTotal = Math.max(0, totalTitles);
  const safeValid = Math.max(0, Math.min(validatedTitles, safeTotal));
  const legitimacyEb = (safeValid + alpha0) / (safeTotal + alpha0 + beta0);
  const isSlopMill = safeTotal >= 8 && legitimacyEb < 0.15;
  return { legitimacyEb, isSlopMill };
}

/**
 * Wilson Score Lower Bound (95% confidence by default, z=1.96).
 */
export function wilsonLowerBound(
  successes: number,
  total: number,
  z = 1.96
): number {
  if (total <= 0) return 0;
  const p = Math.max(0, Math.min(1, successes / total));
  const z2 = z * z;
  const denom = 1 + z2 / total;
  const center = p + z2 / (2 * total);
  const margin = z * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total);
  return Math.max(0, (center - margin) / denom);
}

/**
 * Day-1 + Rolling Discount-Spam Detector.
 * Uses Wilson lower bound when >=10 days of price history exist,
 * and falls back to Day-1 deep discount + zero external/retail footprint check.
 */
export function detectDiscountSpam(params: {
  bestDiscountPct: number;
  criticCount: number;
  userCount: number;
  wikiPageviews30d: number;
  obsDays90d?: number;
  deepSaleDays90d?: number;
  hasPhysical?: boolean;
  publisherName?: string | null;
  eshopPopularityRank?: number | null;
}): boolean {
  if (
    params.hasPhysical ||
    isEstablishedPublisher(params.publisherName) ||
    (params.eshopPopularityRank != null && params.eshopPopularityRank <= 500)
  ) {
    return false;
  }

  const noExternalValidation =
    params.criticCount === 0 &&
    params.userCount < 5 &&
    params.wikiPageviews30d < 200;
  if (!noExternalValidation) return false;

  const obs = params.obsDays90d ?? 1;
  const deepDays = params.deepSaleDays90d ?? (params.bestDiscountPct >= 75 ? 1 : 0);
  if (obs >= 10) {
    return wilsonLowerBound(deepDays, obs, 1.96) >= 0.6;
  }
  return params.bestDiscountPct >= 75;
}

/**
 * Asymmetric Fake Clone Detector:
 * Flags unreviewed digital-only knockoffs mimicking multi-word flagship titles from
 * a different publisher/franchise without misclassifying distinct short names.
 */
export function detectCloneRisk(
  candidate: {
    title: string;
    publisherName: string | null;
    franchiseId: number | null;
    criticCount: number;
    wikiPageviews30d: number;
    hasPhysical?: boolean;
    eshopPopularityRank?: number | null;
  },
  topReferenceTitles: Array<{
    title: string;
    publisherName: string | null;
    franchiseId: number | null;
  }>
): { cloneRiskScore: number; cloneTargetTitle: string | null } {
  if (
    candidate.criticCount >= 3 ||
    candidate.wikiPageviews30d >= 200 ||
    candidate.hasPhysical ||
    isEstablishedPublisher(candidate.publisherName) ||
    (candidate.eshopPopularityRank != null && candidate.eshopPopularityRank <= 500)
  ) {
    return { cloneRiskScore: 0, cloneTargetTitle: null };
  }
  const candTokens = tokenizeNormalized(candidate.title);
  if (candTokens.length < 2) {
    return { cloneRiskScore: 0, cloneTargetTitle: null };
  }
  const candPub = normalizeText(candidate.publisherName ?? "");

  let maxSim = 0;
  let targetTitle: string | null = null;

  for (const ref of topReferenceTitles) {
    const refPub = normalizeText(ref.publisherName ?? "");
    if (candPub && refPub && candPub === refPub) continue;
    if (
      candidate.franchiseId != null &&
      ref.franchiseId != null &&
      candidate.franchiseId === ref.franchiseId
    ) {
      continue;
    }

    const refTokens = tokenizeNormalized(ref.title);
    if (refTokens.length < 2) continue;

    const jw = jaroWinkler(candidate.title, ref.title);
    const softJac = softTokenJaccard(candTokens, refTokens);
    if (softJac < 0.45) continue;

    const combined = 0.55 * jw + 0.45 * softJac;

    if (combined > maxSim) {
      maxSim = combined;
      targetTitle = ref.title;
    }
  }

  if (maxSim < 0.72) {
    return { cloneRiskScore: 0, cloneTargetTitle: null };
  }
  return {
    cloneRiskScore: Number(Math.min(1, maxSim).toFixed(3)),
    cloneTargetTitle: targetTitle,
  };
}

/**
 * Release-Origin Classifier separating modern originals, modern ports/remasters
 * (e.g. Dying Light), and barebones retro reissues (e.g. Arcade Archives).
 */
export function classifyReleaseOrigin(params: {
  firstReleaseYear: number | null;
  switchReleaseYear: number | null;
  criticCount: number;
  title: string;
  keywords?: string[];
}): ReleaseOrigin {
  const firstYear = params.firstReleaseYear;
  const switchYear = params.switchReleaseYear ?? firstYear;
  if (!firstYear || !switchYear) return "modern_original";

  const ageGap = switchYear - firstYear;
  if (ageGap <= 3) return "modern_original";

  const lowerTitle = params.title.toLowerCase();
  const isArcadeArchive =
    lowerTitle.includes("arcade archives") ||
    lowerTitle.includes("aca neogeo") ||
    lowerTitle.includes("g-mode archives");
  if (isArcadeArchive) return "retro_reissue";

  const kwText = (params.keywords ?? []).join(" ").toLowerCase();
  const isVerifiedRemaster =
    lowerTitle.includes("remaster") ||
    lowerTitle.includes("remake") ||
    lowerTitle.includes("definitive") ||
    lowerTitle.includes("royal") ||
    kwText.includes("remaster") ||
    kwText.includes("remake");

  if (ageGap < 15 || params.criticCount >= 5 || isVerifiedRemaster) {
    return "modern_port_or_remaster";
  }
  return "retro_reissue";
}

/**
 * Bayesian Weighted Quality Score Q(g) + Bounded Post-Launch Redemption Q_eff(g).
 */
export function computeBayesianAndEffectiveQuality(params: {
  criticScore: number | null;
  criticCount: number;
  userScore: number | null;
  userCount: number;
  postLaunchRedemption: boolean;
}): { bayesianScore: number; effectiveQualityScore: number } {
  const cCount = Math.max(0, params.criticCount);
  const uCount = Math.max(0, params.userCount);
  const effectiveVolume = cCount * 2 + uCount;

  if (effectiveVolume === 0) {
    return {
      bayesianScore: UNREVIEWED_PRIOR,
      effectiveQualityScore: UNREVIEWED_PRIOR,
    };
  }

  let weightedSum = 0;
  let weightTotal = 0;
  if (params.criticScore != null && cCount > 0) {
    weightedSum += params.criticScore * (cCount * 2);
    weightTotal += cCount * 2;
  }
  if (params.userScore != null && uCount > 0) {
    weightedSum += params.userScore * uCount;
    weightTotal += uCount;
  }
  const rawAvg = weightTotal > 0 ? weightedSum / weightTotal : UNREVIEWED_PRIOR;

  const bayesianScore =
    (effectiveVolume / (effectiveVolume + BAYESIAN_PRIOR_M)) * rawAvg +
    (BAYESIAN_PRIOR_M / (effectiveVolume + BAYESIAN_PRIOR_M)) * BAYESIAN_MEAN_C;

  let effectiveQualityScore = bayesianScore;

  const hasStrongPlayerDelta =
    params.userScore != null &&
    params.criticScore != null &&
    params.userScore - params.criticScore >= 12 &&
    uCount >= 30;

  if (params.postLaunchRedemption || hasStrongPlayerDelta) {
    const eta = Math.min(0.5, 0.25 + 0.25 * Math.min(1, uCount / 150));
    const postTarget = Math.min(
      96,
      Math.max(bayesianScore + 6, params.userScore ?? bayesianScore + 8)
    );
    effectiveQualityScore = Math.max(
      bayesianScore,
      (1 - eta) * bayesianScore + eta * postTarget
    );
  }

  return {
    bayesianScore: Number(bayesianScore.toFixed(2)),
    effectiveQualityScore: Number(effectiveQualityScore.toFixed(2)),
  };
}

/**
 * Logistic Craft & Legitimacy Score L_craft in [0, 100].
 * High-craft pixel indies like Stardew Valley score >90 while AI slop / asset flips score <35.
 */
export function computeCraftLegitimacyScore(params: {
  criticCount: number;
  userCount: number;
  wikiPageviews30d: number;
  eshopPopularityRank?: number | null;
  hasPhysical?: boolean;
  publisherName?: string | null;
  publisherLegitimacyEb: number;
  isSlopMill: boolean;
  effectiveQualityScore: number;
  isDiscountSpam: boolean;
  cloneRiskScore: number;
  slopRisk: SlopRisk;
}): number {
  const establishedPub = isEstablishedPublisher(params.publisherName);
  const x1 = Math.min(1, Math.log1p(Math.max(0, params.criticCount)) / Math.log1p(50));
  const x2 = Math.min(1, Math.log1p(Math.max(0, params.userCount)) / Math.log1p(200));
  const x3 = Math.min(1, Math.log1p(Math.max(0, params.wikiPageviews30d)) / Math.log1p(25000));
  const x4 = Math.max(
    establishedPub ? 0.65 : 0,
    Math.min(1, params.publisherLegitimacyEb)
  );
  const x5 = Math.max(0, Math.min(1, params.effectiveQualityScore / 100));
  const x6 =
    (params.hasPhysical ? 0.5 : 0) +
    (params.eshopPopularityRank != null && params.eshopPopularityRank <= 500 ? 0.5 : 0);

  const pSpam = params.isDiscountSpam ? 1 : 0;
  const pClone = Math.max(0, Math.min(1, params.cloneRiskScore));
  const pSlop =
    params.slopRisk === "high" ? 1 : params.slopRisk === "suspicious" ? 0.5 : 0;
  const pMill =
    params.isSlopMill &&
    params.criticCount === 0 &&
    !params.hasPhysical &&
    !establishedPub
      ? 1
      : 0;
  const cleanBonus =
    !params.isDiscountSpam &&
    !pMill &&
    params.cloneRiskScore === 0 &&
    params.slopRisk === "none"
      ? 0.65
      : 0;

  const z =
    -1.6 +
    cleanBonus +
    2.2 * x1 +
    1.4 * x2 +
    1.8 * x3 +
    1.5 * x4 +
    1.3 * x5 +
    0.6 * x6 -
    2.4 * pSpam -
    2.8 * pClone -
    2.6 * pSlop -
    1.8 * pMill;

  const score = 100 / (1 + Math.exp(-z));
  return Number(Math.max(0, Math.min(100, score)).toFixed(1));
}

export function inferProductionTier(params: {
  craftLegitimacyScore: number;
  releaseOrigin: ReleaseOrigin;
  criticCount: number;
  wikiPageviews30d: number;
  publisherName: string | null;
  genres?: string[];
  reportedSalesMillions?: number | null;
}): ProductionTier {
  if (params.craftLegitimacyScore < 35) return "suspected_slop";
  if (params.releaseOrigin === "retro_reissue") return "retro_reissue";

  const isMajorPub = isEstablishedPublisher(params.publisherName);
  const isIndieTagged = (params.genres ?? []).some(
    (g) => g.toLowerCase() === "indie"
  );

  if (
    isMajorPub &&
    !isIndieTagged &&
    (params.criticCount >= 35 ||
      params.wikiPageviews30d >= 20000 ||
      (params.reportedSalesMillions ?? 0) >= 2)
  ) {
    return "aaa";
  }
  if (!isIndieTagged && (params.criticCount >= 20 || isMajorPub)) {
    return "aa";
  }
  return "indie_craft";
}

/**
 * Hidden Gem Index G_gem = z(Q_eff) - lambda * z(ln(1 + mindshare)).
 * Computed strictly across legitimate titles (craftLegitimacyScore >= 50)
 * so unreviewed zero-mindshare slop never skews cohort statistics or impersonates gems.
 */
export function computeHiddenGemScores(
  games: Array<{
    id: number;
    effectiveQualityScore: number;
    craftLegitimacyScore: number;
    wikiPageviews30d: number;
    criticCount: number;
    userCount: number;
  }>,
  lambda = 0.85
): Map<number, number> {
  const result = new Map<number, number>();
  if (games.length === 0) return result;

  const legit = games.filter((g) => g.craftLegitimacyScore >= 50);
  if (legit.length === 0) {
    for (const g of games) result.set(g.id, -3);
    return result;
  }

  const mindshareOf = (g: (typeof games)[number]) =>
    Math.log1p(
      Math.max(0, g.wikiPageviews30d) +
        250 * Math.max(0, g.criticCount) +
        40 * Math.max(0, g.userCount)
    );

  const qVals = legit.map((g) => g.effectiveQualityScore);
  const mVals = legit.map(mindshareOf);

  const mean = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;
  const std = (arr: number[], mu: number) => {
    const v =
      arr.reduce((acc, val) => acc + (val - mu) * (val - mu), 0) / arr.length;
    return Math.sqrt(v) || 1;
  };

  const qMean = mean(qVals);
  const qStd = Math.max(5, std(qVals, qMean));
  const mMean = mean(mVals);
  const mStd = Math.max(1, std(mVals, mMean));

  for (const g of games) {
    if (g.craftLegitimacyScore < 50) {
      result.set(g.id, -3);
      continue;
    }
    const zQ = (g.effectiveQualityScore - qMean) / qStd;
    const zM = (mindshareOf(g) - mMean) / mStd;
    result.set(g.id, Number((zQ - lambda * zM).toFixed(3)));
  }

  return result;
}
