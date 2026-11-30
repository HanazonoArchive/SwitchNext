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
  if (amount == null || Number.isNaN(amount) || amount < 0) return null;
  const rate = fx[currency as keyof FxRates];
  if (!rate || rate <= 0) return amount;
  return Number((amount / rate).toFixed(2));
}

export interface LiveNintendoPriceEntry {
  nsuid: string;
  salesStatus: string;
  regularPrice: number | null;
  salePrice: number | null;
  discountPct: number;
}

/**
 * Fetches live storefront prices & sales_status in batches of 50 NSUIDs from
 * Nintendo's public ec.nintendo.com price API to backfill missing feed prices.
 */
export async function fetchLiveNintendoPrices(
  country: "US" | "GB" | "JP",
  lang: "en" | "ja",
  nsuids: string[],
  maxItems = 250
): Promise<Map<string, LiveNintendoPriceEntry>> {
  const result = new Map<string, LiveNintendoPriceEntry>();
  const uniqueIds = Array.from(
    new Set(
      nsuids
        .map((id) => id.trim())
        .filter((id) => /^\d{10,20}$/.test(id))
    )
  ).slice(0, maxItems);
  if (uniqueIds.length === 0) return result;

  const parseRaw = (raw: string | number | null | undefined): number | null => {
    if (raw == null) return null;
    const n = typeof raw === "number" ? raw : Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : null;
  };

  for (let i = 0; i < uniqueIds.length; i += 50) {
    const batch = uniqueIds.slice(i, i + 50);
    const url = `https://api.ec.nintendo.com/v1/price?country=${country}&lang=${lang}&ids=${batch.join(",")}`;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) continue;
      const json = (await res.json()) as {
        prices?: Array<{
          title_id?: number | string;
          sales_status?: string;
          regular_price?: { raw_value?: string | number };
          discount_price?: { raw_value?: string | number };
        }>;
      };
      for (const row of json.prices ?? []) {
        const nsuid = row.title_id != null ? String(row.title_id) : "";
        if (!nsuid) continue;
        const salesStatus = (row.sales_status ?? "").toLowerCase();
        const regularPrice = parseRaw(row.regular_price?.raw_value);
        const rawSale = parseRaw(row.discount_price?.raw_value);
        const salePrice =
          rawSale !== null && (regularPrice === null || rawSale < regularPrice)
            ? rawSale
            : null;
        const discountPct =
          regularPrice !== null &&
          regularPrice > 0 &&
          salePrice !== null &&
          salePrice < regularPrice
            ? Math.round(((regularPrice - salePrice) / regularPrice) * 100)
            : 0;
        result.set(nsuid, {
          nsuid,
          salesStatus,
          regularPrice,
          salePrice,
          discountPct,
        });
      }
    } catch {
      // Non-fatal network warning; callers retain original item data
    }
  }

  return result;
}

/**
 * Queries Nintendo's ec.nintendo.com price API for items lacking feed pricing and
 * applies live price, discount, and termination/cartridge status in place.
 */
export async function backfillMissingPricesFromNintendoApi(params: {
  items: NormalizedEshopItem[];
  country: "US" | "GB" | "JP";
  lang: "en" | "ja";
  currency: "USD" | "GBP" | "JPY";
  fx: FxRates;
  markNotFoundPhysicalAsDelisted?: boolean;
  includeDelistedTargets?: boolean;
}): Promise<void> {
  const targets = params.items.filter(
    (item) =>
      item.priceUsdEquiv == null &&
      Boolean(item.nsuid) &&
      (params.includeDelistedTargets ? true : !item.isDelisted)
  );
  if (targets.length === 0) return;

  const livePrices = await fetchLiveNintendoPrices(
    params.country,
    params.lang,
    targets.map((item) => item.nsuid!)
  );

  for (const item of targets) {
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
    } else if (
      params.markNotFoundPhysicalAsDelisted &&
      live.salesStatus === "not_found" &&
      item.hasPhysical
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
