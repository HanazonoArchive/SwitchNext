import {
  classifyReleaseOrigin,
  computeBayesianAndEffectiveQuality,
  computeCraftLegitimacyScore,
  computeHiddenGemScores,
  computePublisherLegitimacyEB,
  detectCloneRisk,
  detectDiscountSpam,
  inferProductionTier,
  isEstablishedPublisher,
  normalizeText,
} from "../../src/lib/scoring";
import type { EditionType, SlopRisk } from "../../src/lib/types";

export function classifyEditionType(title: string, isDlcFlag = false): EditionType {
  if (isDlcFlag) return "dlc";
  const lower = title.toLowerCase();
  if (
    lower.includes("upgrade pack") ||
    lower.includes("expansion pass") ||
    lower.includes("season pass") ||
    /\bdlc\b/.test(lower) ||
    /(シーズンパス|追加パック|追加コンテンツ|エキスパンション)/.test(title)
  ) {
    return "dlc";
  }
  if (lower.includes("switch 2 edition") || lower.includes("switch™ 2 edition")) {
    return "switch2_edition";
  }
  if (
    lower.includes("deluxe") ||
    lower.includes("platinum edition") ||
    lower.includes("complete edition") ||
    lower.includes("definitive edition") ||
    lower.includes("gold edition") ||
    lower.includes("goty") ||
    lower.includes("collection") ||
    lower.includes("bundle")
  ) {
    return "deluxe_bundle";
  }
  return "base";
}

export function deriveCanonicalGameId(params: {
  title: string;
  applicationId?: string | null;
  productCodeCore?: string | null;
  igdbId?: number | null;
}): string {
  if (params.productCodeCore && params.productCodeCore.length >= 4) {
    return `code:${params.productCodeCore.toUpperCase()}`;
  }
  if (params.applicationId && params.applicationId.length >= 12) {
    // Switch base application IDs share the first 12 hex digits across base/DLC
    return `tid:${params.applicationId.slice(0, 12).toLowerCase()}`;
  }
  if (params.igdbId) {
    return `igdb:${params.igdbId}`;
  }
  const stripped = normalizeText(params.title)
    .replace(
      /\b(nintendo switch 2 edition|switch 2 edition|upgrade pack|deluxe|platinum|definitive|complete|ultimate|gold|collectors|edition|bundle)\b/g,
      ""
    )
    .replace(/\s+/g, " ")
    .trim();
  return `title:${stripped || normalizeText(params.title)}`;
}

export interface RawPublisherStatsInput {
  publisherName: string | null;
  criticCount: number;
  wikiPageviews30d: number;
  eshopPopularityRank: number | null;
  hasPhysical?: boolean;
  isDiscountSpam: boolean;
}

export function buildPublisherLegitimacyMap(items: RawPublisherStatsInput[]) {
  const counts = new Map<
    string,
    {
      name: string;
      totalTitles: number;
      validatedTitles: number;
      spamTitles: number;
    }
  >();

  for (const item of items) {
    const rawName = item.publisherName?.trim() || "Unknown Publisher";
    const norm = normalizeText(rawName) || "unknown";
    const entry = counts.get(norm) ?? {
      name: rawName,
      totalTitles: 0,
      validatedTitles: 0,
      spamTitles: 0,
    };
    entry.totalTitles += 1;
    const isValidated =
      item.criticCount >= 3 ||
      item.wikiPageviews30d >= 500 ||
      Boolean(item.hasPhysical) ||
      isEstablishedPublisher(rawName) ||
      (item.eshopPopularityRank != null && item.eshopPopularityRank <= 1000);
    if (isValidated) entry.validatedTitles += 1;
    if (item.isDiscountSpam) entry.spamTitles += 1;
    counts.set(norm, entry);
  }

  const out = new Map<
    string,
    {
      name: string;
      normalizedName: string;
      totalTitles: number;
      validatedTitles: number;
      spamTitles: number;
      legitimacyEb: number;
      isSlopMill: boolean;
    }
  >();

  for (const [norm, c] of counts.entries()) {
    const established = isEstablishedPublisher(c.name);
    const eb = computePublisherLegitimacyEB(c.validatedTitles, c.totalTitles);
    const legitimacyEb = established ? Math.max(0.65, eb.legitimacyEb) : eb.legitimacyEb;
    const confirmedSlopMill =
      !established && eb.isSlopMill && c.spamTitles >= 2;
    out.set(norm, {
      ...c,
      normalizedName: norm,
      legitimacyEb,
      isSlopMill: confirmedSlopMill,
    });
  }
  return out;
}

export {
  classifyReleaseOrigin,
  computeBayesianAndEffectiveQuality,
  computeCraftLegitimacyScore,
  computeHiddenGemScores,
  detectCloneRisk,
  detectDiscountSpam,
  inferProductionTier,
};
export type { SlopRisk };
