import { formatPriceFromUsd } from "@/lib/currency";
import { formatJpListingCaveat, isGenuineJpExclusive } from "@/lib/jpImport";
import { resolveGamePricing } from "@/lib/pricing";
import {
  getRatingStyle,
  isUnratedGame,
  UNRATED_VISUAL_STYLE,
  type RatingVisualStyle,
} from "@/lib/ratingStyle";
import { sanitizeEnglishTags } from "@/lib/tags";
import type { GameRecord, ScoreBreakdown } from "@/lib/types";

export interface CardViewModel {
  priceLabel: string;
  isSale: boolean;
  isDelisted: boolean;
  isPhysicalOnly: boolean;
  isUnrated: boolean;
  ratingDisplay: string;
  ratingTooltip: string;
  ratingStyle: RatingVisualStyle;
  playtimeLabel: string;
  yearLabel: string;
  isJpImport: boolean;
  signalText: string;
  tasteMatchBadge: string | null;
  tasteMatchStyle: RatingVisualStyle | null;
  tasteTags: string[];
  personalizedFitNote: string | null;
  caveatText: string | null;
  detailedDesc: string | null;
  detailedTags: string[];
}

export function formatPriceBadge(
  game: GameRecord,
  countryCode: string,
  fxRates: Record<string, number>
): { label: string; isSale: boolean } {
  const pricing = resolveGamePricing(game);
  if (pricing.isDelisted) {
    return {
      label: game.hasPhysical ? "Cartridge Only" : "Delisted",
      isSale: false,
    };
  }
  const effective = pricing.effectivePriceUsd;
  if (effective == null) {
    return {
      label: pricing.physicalOnly && game.hasPhysical ? "Cartridge Only" : "Price N/A",
      isSale: false,
    };
  }
  if (effective === 0) return { label: "Free / Upgrade", isSale: false };

  const formatted = formatPriceFromUsd(effective, countryCode, fxRates);
  const regTag = pricing.cheapestOffer
    ? pricing.cheapestOffer.region === "US"
      ? ""
      : ` ${pricing.cheapestOffer.region}`
    : !game.regionsAvailable.includes("US") &&
        game.regionsAvailable.includes("JP")
      ? " JP"
      : "";
  if (pricing.effectiveDiscountPct > 0) {
    return {
      label: `${formatted} (-${pricing.effectiveDiscountPct}%)${regTag}`,
      isSale: true,
    };
  }
  return { label: `${formatted}${regTag}`, isSale: false };
}

export function formatDescriptionPreview(
  raw: string | null | undefined
): string | null {
  if (!raw) return null;
  return raw.replace(/\s+/g, " ").trim() || null;
}

export function cleanCaveat(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (
    lower.includes("no switch 2 upgrade") ||
    lower.includes("minimal caveats") ||
    lower === "smaller critic sample size"
  ) {
    return null;
  }
  return trimmed;
}

export function buildCardViewModel(params: {
  game: GameRecord;
  scores: ScoreBreakdown;
  pulledBy?: string;
  fitSummary?: string;
  caveat?: string;
  showMatchBadge?: boolean;
  countryCode: string;
  fxRates: Record<string, number>;
}): CardViewModel {
  const {
    game,
    scores,
    pulledBy,
    fitSummary,
    caveat,
    showMatchBadge = false,
    countryCode,
    fxRates,
  } = params;

  const pricing = resolveGamePricing(game);
  const price = formatPriceBadge(game, countryCode, fxRates);
  const isUnrated = isUnratedGame(game);
  const numericRating = Math.round(game.effectiveQualityScore);
  const ratingDisplay = isUnrated ? "—" : String(numericRating);
  const ratingTooltip = isUnrated
    ? "Not enough reviews yet"
    : "Weighted critic and player rating out of 100";
  const ratingStyle = isUnrated
    ? UNRATED_VISUAL_STYLE
    : getRatingStyle(numericRating);
  const playtimeLabel =
    game.hltbMainH && game.hltbMainH > 0
      ? `${Number.isInteger(game.hltbMainH) ? game.hltbMainH : game.hltbMainH.toFixed(1)}h`
      : "N/A";
  const isJpImport = isGenuineJpExclusive(game);

  const editorialPitch =
    formatDescriptionPreview(game.oneLineHook) ||
    formatDescriptionPreview(game.summary) ||
    `${!isUnrated && numericRating >= 82 ? "Acclaimed" : "Notable"} ${
      game.genres.slice(0, 2).join(" & ") || "Switch"
    } experience.`;

  const validPulledBy =
    pulledBy && !pulledBy.startsWith("Fits ") && !pulledBy.startsWith("Top ")
      ? pulledBy
      : null;

  const defaultSignal =
    scores.matchedPulledBy.length > 0 && scores.tasteMatch >= 55
      ? `Picked for your ${scores.matchedPulledBy[0]} taste — ${editorialPitch}`
      : validPulledBy && !fitSummary
        ? `${validPulledBy} — ${editorialPitch}`
        : editorialPitch;

  const jpCaveat = formatJpListingCaveat(game);
  const caveatText =
    cleanCaveat(caveat) ??
    (game.isCloudVersion
      ? "Cloud streaming required"
      : jpCaveat ??
        (game.postLaunchRedemption
          ? "Post-launch updates lifted player consensus"
          : game.hasDemo
            ? "Free eShop demo available"
            : game.hasSwitch2Upgrade
              ? "Switch 2 Edition / upgrade available"
              : null));

  const yearLabel =
    game.switchReleaseYear &&
    game.firstReleaseYear &&
    game.switchReleaseYear > game.firstReleaseYear
      ? `${game.firstReleaseYear} | Switch ${game.switchReleaseYear}`
      : `${game.switchReleaseYear ?? game.firstReleaseYear ?? "—"}`;

  const personalizedFitNote =
    fitSummary?.trim() ||
    (scores.matchedPulledBy.length > 0 && scores.tasteMatch >= 55
      ? `Picked for your ${scores.matchedPulledBy[0]} taste`
      : validPulledBy);

  const signalText = fitSummary || defaultSignal;
  const detailedDesc = formatDescriptionPreview(game.summary || signalText);
  const detailedTags = sanitizeEnglishTags([
    ...game.genres,
    ...game.mechanicsTags,
  ]).slice(0, 6);

  const fitPct = Math.round(scores.tasteMatch);
  const tasteTags = showMatchBadge
    ? sanitizeEnglishTags(scores.matchedTags).slice(0, 2)
    : [];
  const tasteMatchBadge = showMatchBadge ? `${fitPct}% Match` : null;
  const tasteMatchStyle = showMatchBadge ? getRatingStyle(fitPct) : null;

  return {
    priceLabel: price.label,
    isSale: price.isSale,
    isDelisted: pricing.isDelisted,
    isPhysicalOnly: pricing.physicalOnly,
    isUnrated,
    ratingDisplay,
    ratingTooltip,
    ratingStyle,
    playtimeLabel,
    yearLabel,
    isJpImport,
    signalText,
    tasteMatchBadge,
    tasteMatchStyle,
    tasteTags,
    personalizedFitNote,
    caveatText,
    detailedDesc,
    detailedTags,
  };
}
