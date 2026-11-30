import type { RegionCode } from "../../../src/lib/types";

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
  if (amount == null || Number.isNaN(amount)) return null;
  const rate = fx[currency as keyof FxRates];
  if (!rate || rate <= 0) return amount;
  return Number((amount / rate).toFixed(2));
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
