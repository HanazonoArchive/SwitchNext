import { formatJpListingCaveat } from "@/lib/jpImport";
import {
  getRatingStyle,
  isUnratedGame,
  UNRATED_VISUAL_STYLE,
} from "@/lib/ratingStyle";
import { sanitizeEnglishTags } from "@/lib/tags";
import type { GameRecord, ScoreBreakdown } from "@/lib/types";

export const HAS_JAPANESE_REGEX = /[\u3040-\u30ff\u4e00-\u9faf]/;

export function formatTag(tag: string): string {
  return tag
    .replace(/-/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatPerfLabel(tier: GameRecord["switchPerfTier"]): string {
  switch (tier) {
    case "solid_60":
      return "Native 60 fps";
    case "stable_30":
      return "Locked 30 fps (Switch 1)";
    case "compromised":
      return "Variable frame rate on Switch 1";
    case "cloud":
      return "Cloud streaming only";
    default:
      return "Standard Switch release";
  }
}

export function formatTierLabel(tier: GameRecord["productionTier"]): string {
  switch (tier) {
    case "aaa":
      return "AAA";
    case "aa":
      return "AA";
    case "indie_craft":
      return "Indie";
    case "retro_reissue":
      return "Retro";
    case "suspected_slop":
      return "Unverified";
    default:
      return "Standard";
  }
}

export function formatOriginLabel(origin: GameRecord["releaseOrigin"]): string {
  switch (origin) {
    case "modern_original":
      return "Modern Original";
    case "modern_port_or_remaster":
      return "Port / Remaster";
    case "retro_reissue":
      return "Classic Reissue";
    default:
      return "Switch Release";
  }
}

export interface HiddenGemHintInput {
  score: number;
  criticCount: number;
  userCount: number;
  wikiPageviews30d: number;
}

export function formatHiddenGemHint(input: HiddenGemHintInput): string {
  if (input.criticCount === 0 && input.userCount === 0) {
    return "Not enough review data to judge";
  }
  if (input.score >= 70) {
    return "High review quality despite low mainstream buzz — true hidden gem";
  }
  if (input.score >= 45) {
    return "Strong critical standing with moderate mainstream awareness";
  }
  return "Already widely known relative to its review scores";
}

export function formatTrackRecordHint(
  game: Pick<
    GameRecord,
    "wikiPageviews30d" | "publisherLegitimacyEb" | "criticCount" | "userCount"
  >
): string {
  const noPublisherSignal =
    game.publisherLegitimacyEb == null ||
    (game.criticCount === 0 &&
      game.userCount === 0 &&
      game.publisherLegitimacyEb <= 0.35);
  if (game.wikiPageviews30d === 0 && noPublisherSignal) {
    return "Limited data: score is mostly neutral by default";
  }
  if (game.wikiPageviews30d <= 0) {
    return "Based on publisher reputation";
  }
  return `Publisher reputation and sustained interest (${game.wikiPageviews30d.toLocaleString()} monthly Wikipedia readers)`;
}

export function getVerdictRowLabel(params: {
  isEditorialVerdict: boolean;
  isTranslated: boolean;
}): "Verdict" | "Store description (translated)" | "Store description" {
  if (params.isEditorialVerdict) return "Verdict";
  return params.isTranslated
    ? "Store description (translated)"
    : "Store description";
}

export function formatSingleParagraph(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(/\s+/g, " ").trim();
  if (!cleaned) return null;
  if (cleaned.length <= 420) return cleaned;
  const slice = cleaned.slice(0, 420);
  const lastPeriod = Math.max(
    slice.lastIndexOf(". "),
    slice.lastIndexOf("! "),
    slice.lastIndexOf("? ")
  );
  if (lastPeriod >= 180) {
    return slice.slice(0, lastPeriod + 1).trim();
  }
  return `${slice.trim()}...`;
}

export function formatConsoleLabel(
  consoleType: GameRecord["targetConsole"]
): string {
  switch (consoleType) {
    case "switch2":
      return "Switch 2 Exclusive";
    case "both":
      return "Switch 1 | Switch 2";
    default:
      return "Nintendo Switch";
  }
}

const STOREFRONT_NOISE_TAGS = new Set([
  "steam achievements",
  "steam cloud",
  "steam trading cards",
  "steam leaderboards",
  "full controller support",
  "partial controller support",
  "remote play together",
  "remote play on tv",
  "remote play on tablet",
  "family sharing",
  "captions available",
  "includes level editor",
]);

/**
 * Returns true when a hook string merely repeats the opening text of the main description.
 */
export function isHookRedundantWithDescription(
  hook: string | null | undefined,
  description: string | null | undefined
): boolean {
  if (!hook) return true;
  if (!description) return false;
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  const nh = norm(hook);
  const nd = norm(description);
  if (!nh) return true;
  return nd.startsWith(nh.slice(0, Math.min(48, nh.length))) || nd.includes(nh);
}

/**
 * Computes normalized display fields for a game dossier (tags, verdict, rating badge, caveats).
 */
export function buildDossierMetadata(
  game: GameRecord,
  scores: ScoreBreakdown | null
) {
  const allTags = sanitizeEnglishTags([
    ...game.genres,
    ...game.themes,
    ...game.mechanicsTags,
    ...game.perspectives,
    ...game.gameModes,
    ...game.keywords,
  ])
    .filter((t) => !STOREFRONT_NOISE_TAGS.has(t.toLowerCase().replace(/-/g, " ")))
    .map(formatTag)
    .slice(0, 8);

  const descriptionParagraph = formatSingleParagraph(
    game.summary || game.oneLineHook
  );
  const matchedText = scores?.matchedPulledBy.length
    ? scores.matchedPulledBy.join(" | ")
    : scores?.matchedTags.length
      ? scores.matchedTags.map(formatTag).join(", ")
      : null;

  const perfText = formatPerfLabel(game.switchPerfTier);
  const isUnrated = isUnratedGame(game);
  const numericRating = Math.round(game.effectiveQualityScore);
  const ratingDisplay = isUnrated ? "—" : String(numericRating);
  const ratingTooltip = isUnrated
    ? "Not enough reviews yet"
    : "Weighted critic and player rating out of 100";
  const ratingStyle = isUnrated
    ? UNRATED_VISUAL_STYLE
    : getRatingStyle(numericRating);

  const rawCaveat = game.postLaunchNote || null;
  const jpCaveat = formatJpListingCaveat(game);
  const distinctCaveat =
    rawCaveat &&
    rawCaveat.toLowerCase() !== perfText.toLowerCase() &&
    !rawCaveat.toLowerCase().includes("30fps") &&
    !rawCaveat.toLowerCase().includes("no switch 2 upgrade") &&
    !rawCaveat.toLowerCase().includes("minimal caveats")
      ? rawCaveat
      : game.isCloudVersion
        ? "Requires constant high-speed internet"
        : jpCaveat ?? (game.postLaunchNote || null);

  return {
    allTags,
    descriptionParagraph,
    matchedText,
    perfText,
    ratingDisplay,
    ratingTooltip,
    ratingStyle,
    distinctCaveat,
  };
}

/**
 * Returns how many DLC rows fit inside the adjacent Score Breakdown card's height,
 * or null when all rows fit opened without overflowing.
 */
export function computeCollapsedDlcCount(params: {
  rowHeights: number[];
  staticChromeHeight: number;
  targetHeight: number;
  toggleButtonAllowance?: number;
}): number | null {
  const {
    rowHeights,
    staticChromeHeight,
    targetHeight,
    toggleButtonAllowance = 42,
  } = params;
  if (rowHeights.length <= 1 || targetHeight <= 0) return null;

  const totalRowsHeight = rowHeights.reduce((sum, h) => sum + h, 0);
  if (staticChromeHeight + totalRowsHeight <= targetHeight + 1) {
    return null;
  }

  const availableRowsHeight =
    targetHeight - staticChromeHeight - toggleButtonAllowance;
  let used = 0;
  let fitCount = 0;
  for (const h of rowHeights) {
    if (used + h <= availableRowsHeight) {
      used += h;
      fitCount++;
    } else {
      break;
    }
  }

  return Math.max(1, Math.min(fitCount, rowHeights.length - 1));
}
