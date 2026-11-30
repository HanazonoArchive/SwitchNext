import type { GameRecord } from "./types";

export const JP_NO_JAPANESE_REGEX =
  /(日本語に対応しておりません|日本語非対応|日本語は含まれておりません|日本語サポートなし)/;

/**
 * Returns true when a title is listed exclusively under the JP region and has
 * no US/EU storefront entry or offer.
 */
export function hasJpOnlyRegion(
  game: Pick<GameRecord, "regionsAvailable" | "offers">
): boolean {
  const hasUsOrEuRegion =
    game.regionsAvailable.includes("US") || game.regionsAvailable.includes("EU");
  const hasUsOrEuOffer = game.offers?.some(
    (o) => o.region === "US" || o.region === "EU"
  );
  return (
    !hasUsOrEuRegion && !hasUsOrEuOffer && game.regionsAvailable.includes("JP")
  );
}

/**
 * Returns true when a JP storefront description explicitly states that the game
 * does not support Japanese, indicating an unlinked Western/global release.
 */
export function lacksJapaneseText(summary: string | null | undefined): boolean {
  return Boolean(summary && JP_NO_JAPANESE_REGEX.test(summary));
}

export function hasJapaneseLanguageSupport(
  supportedLanguages: string[]
): boolean {
  return supportedLanguages.some((lang) => {
    const norm = lang.trim().toLowerCase();
    return (
      norm === "ja" ||
      norm === "jp" ||
      norm === "jpn" ||
      norm.startsWith("ja_") ||
      norm.startsWith("ja-") ||
      norm === "日本語"
    );
  });
}

/**
 * Conservative exclusivity guard: only treats a JP-only listing as a true
 * JP eShop exclusive when it lacks US/EU offers, does not declare Japanese
 * unsupported in its store text, and either lacks English or explicitly lists
 * Japanese language support.
 */
export function isGenuineJpExclusive(
  game: Pick<
    GameRecord,
    | "regionsAvailable"
    | "offers"
    | "supportsEnglish"
    | "supportedLanguages"
    | "summary"
    | "oneLineHook"
  >
): boolean {
  if (!hasJpOnlyRegion(game)) return false;
  if (lacksJapaneseText(game.summary) || lacksJapaneseText(game.oneLineHook)) {
    return false;
  }
  return (
    !game.supportsEnglish ||
    hasJapaneseLanguageSupport(game.supportedLanguages)
  );
}

/**
 * Returns a conservative region caveat for JP-only listings so unlinked Western
 * titles are labeled "JP eShop listing" instead of "JP eShop exclusive".
 */
export function formatJpListingCaveat(
  game: Pick<
    GameRecord,
    | "regionsAvailable"
    | "offers"
    | "supportsEnglish"
    | "supportedLanguages"
    | "summary"
    | "oneLineHook"
  >
): string | null {
  if (!hasJpOnlyRegion(game)) return null;
  if (isGenuineJpExclusive(game)) {
    return game.supportsEnglish
      ? "JP eShop exclusive | English supported"
      : "JP eShop exclusive | Japanese only";
  }
  return "JP eShop listing";
}
