import { getGamesAmerica, type GameUS } from "nintendo-switch-eshop";
import { getReleaseYearCeiling } from "../dateBounds";
import {
  backfillMissingPricesFromNintendoApi,
  convertToUsd,
  type FxRates,
  type NormalizedEshopItem,
} from "./fx";

/**
 * Prioritizes Switch 2 listings, newer release years, full-price >= $4.99
 * releases, entries with descriptions, and deterministic alphabetical titles.
 */
export function compareUsCatalogGames(
  a: Pick<GameUS, "platform" | "releaseDateDisplay" | "msrp" | "description" | "title">,
  b: Pick<GameUS, "platform" | "releaseDateDisplay" | "msrp" | "description" | "title">
): number {
  const aSw2 = (a.platform ?? "").toLowerCase().includes("switch 2") ? 1 : 0;
  const bSw2 = (b.platform ?? "").toLowerCase().includes("switch 2") ? 1 : 0;
  if (bSw2 !== aSw2) return bSw2 - aSw2;
  const aYear = Number(a.releaseDateDisplay?.match(/\b(20\d{2})\b/)?.[1] ?? 0);
  const bYear = Number(b.releaseDateDisplay?.match(/\b(20\d{2})\b/)?.[1] ?? 0);
  if (bYear !== aYear) return bYear - aYear;
  const aPrice = typeof a.msrp === "number" && a.msrp >= 4.99 ? 1 : 0;
  const bPrice = typeof b.msrp === "number" && b.msrp >= 4.99 ? 1 : 0;
  if (bPrice !== aPrice) return bPrice - aPrice;
  const descDiff = (b.description ? 1 : 0) - (a.description ? 1 : 0);
  if (descDiff !== 0) return descDiff;
  return (a.title ?? "").localeCompare(b.title ?? "", "en", {
    sensitivity: "base",
  });
}

export async function fetchUsEshopCatalog(
  fx: FxRates,
  limit = 2500
): Promise<NormalizedEshopItem[]> {
  try {
    const allRaw: GameUS[] = await getGamesAmerica();
    const isRealGame = (g: GameUS) => {
      const lower = (g.title ?? "").toLowerCase();
      return !(
        lower.includes("upgrade pack") ||
        lower.includes("expansion pass") ||
        lower.includes("season pass") ||
        /\bdlc\b/.test(lower)
      );
    };

    const sorted = [...allRaw].filter(isRealGame).sort(compareUsCatalogGames);

    const releaseYearCeiling = getReleaseYearCeiling();
    const mapped = sorted.slice(0, limit).map((g) => {
      const reg =
        typeof g.msrp === "number" && Number.isFinite(g.msrp) && g.msrp >= 0
          ? g.msrp
          : null;
      const rawSale =
        typeof g.salePrice === "number" &&
        Number.isFinite(g.salePrice) &&
        g.salePrice >= 0
          ? g.salePrice
          : null;
      const sale =
        rawSale !== null && (reg === null || rawSale < reg) ? rawSale : null;
      const effective = sale ?? reg;
      const disc =
        reg && sale !== null && reg > 0 && sale < reg
          ? Math.round(((reg - sale) / reg) * 100)
          : 0;
      const yearMatch = g.releaseDateDisplay?.match(/\b(20\d{2})\b/);
      const parsedYear = yearMatch ? Number(yearMatch[1]) : null;
      const isPhysical = (g.howToShop ?? []).some((s) =>
        s.toLowerCase().includes("retail")
      );
      const isDigital = (g.howToShop ?? []).some(
        (s) =>
          s.toLowerCase().includes("nintendo.com") ||
          s.toLowerCase().includes("eshop")
      );

      return {
        region: "US",
        title: g.title,
        masterTitle: g.title,
        nsuid: g.nsuid ?? null,
        productCode: null,
        productCodeCore: null,
        applicationId: null,
        publisher: g.publishers?.[0] ?? null,
        genres: g.genres ?? [],
        supportedLanguages: ["en"],
        supportsEnglish: true,
        hasDemo: false,
        hasPhysical: isPhysical,
        digitalVersion: isDigital || !isPhysical,
        isDelisted: (g.availability ?? []).includes("Discontinued"),
        isDlc: false,
        isSwitch2: (g.platform ?? "").toLowerCase().includes("switch 2"),
        hasSwitch2Upgrade: g.title.toLowerCase().includes("switch 2 edition"),
        ns2CompatibilityCode: null,
        releaseYear: parsedYear && parsedYear <= releaseYearCeiling ? parsedYear : null,
        popularityRank: null,
        currency: "USD",
        regularPrice: reg,
        salePrice: sale,
        priceUsdEquiv: convertToUsd(effective, "USD", fx),
        discountPct: disc,
        eshopUrl: g.url ? `https://www.nintendo.com${g.url}` : null,
        coverUrl: g.horizontalHeaderImage || g.boxart || null,
        excerpt: g.description ?? null,
      } satisfies NormalizedEshopItem;
    });

    await backfillMissingPricesFromNintendoApi({
      items: mapped,
      country: "US",
      lang: "en",
      currency: "USD",
      fx,
      markNotFoundPhysicalAsDelisted: true,
      includeDelistedTargets: true,
      verifyMissingAndDiscounted: true,
      maxItems: 500,
    });

    return mapped;
  } catch (err) {
    console.warn("[eShop US] Non-fatal fetch warning:", err);
    return [];
  }
}
