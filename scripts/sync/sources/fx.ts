import {
  fetchLiveNintendoPrices,
  type LiveNintendoPriceEntry,
} from "../../../src/lib/eshop/livePrices";
import type { RegionCode } from "../../../src/lib/types";

export { fetchLiveNintendoPrices, type LiveNintendoPriceEntry };

export interface NormalizedEshopItem {
  region: RegionCode;
  title: string;
  masterTitle: string;
  nsuid: string | null;
  productCode: string | null;
  productCodeCore: string | null;
  applicationId: string | null;
  publisher: string | null;
  genres: string[];
  supportedLanguages: string[];
  supportsEnglish: boolean;
  hasDemo: boolean;
  hasPhysical: boolean;
  digitalVersion: boolean;
  isDelisted: boolean;
  isDlc: boolean;
  isSwitch2: boolean;
  hasSwitch2Upgrade: boolean;
  ns2CompatibilityCode: number | null;
  releaseYear: number | null;
  popularityRank: number | null;
  currency: string;
  regularPrice: number | null;
  salePrice: number | null;
  priceUsdEquiv: number | null;
  discountPct: number;
  eshopUrl: string | null;
  coverUrl: string | null;
  excerpt: string | null;
}

export type FxRates = { USD: number; EUR: number; GBP: number; JPY: number };

const DEFAULT_FX_PER_USD: FxRates = {
  USD: 1,
  EUR: 0.92,
  GBP: 0.79,
  JPY: 152,
};

export async function fetchDailyFxRates(): Promise<FxRates> {
  try {
    const res = await fetch("https://open.er-api.com/v6/latest/USD", {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return DEFAULT_FX_PER_USD;
    const data = (await res.json()) as { rates?: Record<string, number> };
    return {
      USD: 1,
      EUR: data.rates?.EUR ?? DEFAULT_FX_PER_USD.EUR,
      GBP: data.rates?.GBP ?? DEFAULT_FX_PER_USD.GBP,
      JPY: data.rates?.JPY ?? DEFAULT_FX_PER_USD.JPY,
    };
  } catch {
    return DEFAULT_FX_PER_USD;
  }
}

export function convertToUsd(
  amount: number | null | undefined,
  currency: string,
  fx: FxRates
): number | null {
  if (amount == null || Number.isNaN(amount) || amount < 0) return null;
  const rate = fx[currency as keyof FxRates];
  if (!rate || rate <= 0) return amount;
  return Number((amount / rate).toFixed(2));
}

/**
 * Verifies live prices, active discounts, and termination/cartridge status against
 * Nintendo's public ec.nintendo.com price API in place.
 */
export async function backfillMissingPricesFromNintendoApi(params: {
  items: NormalizedEshopItem[];
  country: "US" | "GB" | "JP";
  lang: "en" | "ja";
  currency: "USD" | "GBP" | "JPY";
  fx: FxRates;
  markNotFoundPhysicalAsDelisted?: boolean;
  includeDelistedTargets?: boolean;
  verifyAllWithNsuid?: boolean;
  verifyMissingAndDiscounted?: boolean;
  maxItems?: number;
}): Promise<void> {
  const candidates = params.items.filter(
    (item) =>
      Boolean(item.nsuid) &&
      (params.verifyAllWithNsuid
        ? true
        : params.verifyMissingAndDiscounted
          ? item.priceUsdEquiv == null || item.discountPct > 0
          : item.priceUsdEquiv == null) &&
      (params.includeDelistedTargets ? true : !item.isDelisted)
  );
  if (candidates.length === 0) return;

  // Prioritize unpriced entries before verifying active discounts within bounded cap
  const sortedTargets = [...candidates].sort((a, b) => {
    const aMissing = a.priceUsdEquiv == null ? 0 : 1;
    const bMissing = b.priceUsdEquiv == null ? 0 : 1;
    if (aMissing !== bMissing) return aMissing - bMissing;
    return b.discountPct - a.discountPct;
  });

  const livePrices = await fetchLiveNintendoPrices(
    params.country,
    params.lang,
    sortedTargets.map((item) => item.nsuid!),
    {
      concurrency: 1,
      delayMsBetweenBatches: 150,
      maxItems: params.maxItems ?? 500,
    }
  );

  for (const item of sortedTargets) {
    const live = livePrices.get(item.nsuid!);
    if (!live) continue;
    if (live.salesStatus === "onsale" && live.regularPrice != null) {
      item.regularPrice = live.regularPrice;
      item.salePrice = live.salePrice;
      item.priceUsdEquiv = convertToUsd(
        live.salePrice ?? live.regularPrice,
        params.currency,
        params.fx
      );
      item.discountPct = live.discountPct;
      item.isDelisted = false;
      item.digitalVersion = true;
    } else if (live.salesStatus === "sales_termination") {
      item.isDelisted = true;
      item.regularPrice = null;
      item.salePrice = null;
      item.priceUsdEquiv = null;
      item.discountPct = 0;
    } else if (live.salesStatus === "unreleased") {
      item.salePrice = null;
      item.discountPct = 0;
    } else if (
      params.markNotFoundPhysicalAsDelisted &&
      live.salesStatus === "not_found" &&
      item.hasPhysical &&
      item.regularPrice == null
    ) {
      item.digitalVersion = false;
      item.isDelisted = true;
    }
  }
}

/**
 * Extracts the 4-character core game identifier shared across regional SKUs.
 * - EU/US Switch 1 (`HACPAURQA` -> `AURQ`) and Switch 2 (`BEEPA...` -> `...`)
 * - JP `search.nintendo.jp` `icode` (5-char title code like `BWMRA` -> `BWMR`)
 */
export function extractProductCodeCore(code: string | null | undefined): string | null {
  if (!code) return null;
  const clean = code.trim().toUpperCase().replace(/-/g, "");
  const hacOrBeeMatch = clean.match(/(?:HAC|BEE)[A-Z]?([A-Z0-9]{4})/);
  if (hacOrBeeMatch) return hacOrBeeMatch[1];
  if (/^[A-Z0-9]{4,6}$/.test(clean)) return clean.slice(0, 4);
  return null;
}
