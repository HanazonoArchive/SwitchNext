import type { EshopOffer, GameRecord, RegionCode } from "./types";

const REGION_TIE_PRIORITY: Record<RegionCode, number> = {
  US: 0,
  EU: 1,
  JP: 2,
};

export type PricingGameInput = Pick<
  GameRecord,
  | "offers"
  | "isDelisted"
  | "hasPhysical"
  | "physicalOnly"
  | "lowestPriceUsdEquiv"
  | "lowestSaleUsdEquiv"
  | "bestDiscountPct"
  | "isDiscountSpam"
  | "regionsAvailable"
>;

export interface ResolvedGamePricing {
  activeOffers: EshopOffer[];
  pricedActiveOffers: EshopOffer[];
  cheapestOffer: EshopOffer | null;
  effectivePriceUsd: number | null;
  effectiveDiscountPct: number;
  isDelisted: boolean;
  physicalOnly: boolean;
}

export interface DossierOfferDisplay {
  offersToShow: EshopOffer[];
  cheapestOffer: EshopOffer | null;
  pricedOfferCount: number;
  hasExcludedDelisted: boolean;
  allDelisted: boolean;
}

/**
 * Returns whether an eShop offer row is currently active/on-sale on its storefront.
 */
export function isActiveOnsaleOffer(
  offer: Pick<EshopOffer, "salesStatus">
): boolean {
  return offer.salesStatus === "onsale";
}

/**
 * Extracts a finite non-negative USD-equivalent price for a regional offer.
 */
export function getOfferUsdEquiv(
  offer: Pick<EshopOffer, "priceUsdEquiv" | "currency" | "salePrice" | "regularPrice">
): number | null {
  if (
    typeof offer.priceUsdEquiv === "number" &&
    Number.isFinite(offer.priceUsdEquiv) &&
    offer.priceUsdEquiv >= 0
  ) {
    return offer.priceUsdEquiv;
  }
  if (offer.currency === "USD") {
    const raw = offer.salePrice ?? offer.regularPrice;
    if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0) {
      return Number(raw.toFixed(2));
    }
  }
  return null;
}

function compareOffersCheapestFirst(a: EshopOffer, b: EshopOffer): number {
  const aUsd = getOfferUsdEquiv(a);
  const bUsd = getOfferUsdEquiv(b);
  if (aUsd !== null && bUsd === null) return -1;
  if (aUsd === null && bUsd !== null) return 1;
  if (aUsd !== null && bUsd !== null && Math.abs(aUsd - bUsd) >= 0.005) {
    return aUsd - bUsd;
  }
  const regionDiff =
    (REGION_TIE_PRIORITY[a.region] ?? 9) - (REGION_TIE_PRIORITY[b.region] ?? 9);
  if (regionDiff !== 0) return regionDiff;
  return b.discountPct - a.discountPct;
}

/**
 * Sorts eShop offers with priced entries first ordered from lowest to highest
 * USD-equivalent price, breaking near-exact ties deterministically (US -> EU -> JP).
 */
export function sortOffersCheapestFirst(offers: EshopOffer[]): EshopOffer[] {
  return [...offers].sort(compareOffersCheapestFirst);
}

/**
 * Computes canonical card/filtering/ranking pricing and availability from regional
 * offers: excludes delisted offers when active on-sale listings exist and always
 * chooses the cheapest priced active regional offer.
 */
export function resolveGamePricing(game: PricingGameInput): ResolvedGamePricing {
  const offers = game.offers ?? [];

  if (offers.length > 0) {
    const activeOffers = sortOffersCheapestFirst(
      offers.filter(isActiveOnsaleOffer)
    );
    const pricedActiveOffers = activeOffers.filter(
      (o) => getOfferUsdEquiv(o) !== null
    );
    const cheapestOffer = pricedActiveOffers[0] ?? null;

    const hasDelistedOffer = offers.some((o) => !isActiveOnsaleOffer(o));
    const isUnpricedPhysicalCartridgeOnly =
      pricedActiveOffers.length === 0 &&
      game.hasPhysical &&
      (hasDelistedOffer || (game.isDelisted && game.physicalOnly));

    const isDelisted =
      pricedActiveOffers.length > 0
        ? false
        : activeOffers.length === 0 || isUnpricedPhysicalCartridgeOnly;

    const physicalOnly =
      !game.hasPhysical
        ? false
        : pricedActiveOffers.length > 0
          ? false
          : Boolean(game.physicalOnly || isUnpricedPhysicalCartridgeOnly);

    const effectivePriceUsd =
      isDelisted || !cheapestOffer ? null : getOfferUsdEquiv(cheapestOffer);

    const effectiveDiscountPct =
      isDelisted || game.isDiscountSpam || !cheapestOffer
        ? 0
        : Math.max(0, Math.round(cheapestOffer.discountPct));

    return {
      activeOffers,
      pricedActiveOffers,
      cheapestOffer,
      effectivePriceUsd,
      effectiveDiscountPct,
      isDelisted,
      physicalOnly,
    };
  }

  const isDelisted = Boolean(game.isDelisted);
  const physicalOnly = Boolean(game.hasPhysical && game.physicalOnly);
  const validSale =
    typeof game.lowestSaleUsdEquiv === "number" &&
    Number.isFinite(game.lowestSaleUsdEquiv) &&
    game.lowestSaleUsdEquiv >= 0
      ? game.lowestSaleUsdEquiv
      : null;
  const validRegular =
    typeof game.lowestPriceUsdEquiv === "number" &&
    Number.isFinite(game.lowestPriceUsdEquiv) &&
    game.lowestPriceUsdEquiv >= 0
      ? game.lowestPriceUsdEquiv
      : null;

  let effectivePriceUsd: number | null = null;
  let effectiveDiscountPct = 0;

  if (!isDelisted) {
    if (validSale !== null && (validRegular === null || validSale <= validRegular)) {
      effectivePriceUsd = validSale;
      effectiveDiscountPct = game.isDiscountSpam
        ? 0
        : Math.max(0, Math.round(game.bestDiscountPct));
    } else if (validRegular !== null) {
      effectivePriceUsd = validRegular;
      effectiveDiscountPct = 0;
    }
  }

  return {
    activeOffers: [],
    pricedActiveOffers: [],
    cheapestOffer: null,
    effectivePriceUsd,
    effectiveDiscountPct,
    isDelisted,
    physicalOnly,
  };
}

/**
 * Returns the regional offer list to display in the Decision Dossier: excludes
 * delisted rows whenever any active on-sale listing exists and orders cheapest first.
 */
export function getDossierDisplayOffers(game: PricingGameInput): DossierOfferDisplay {
  const offers = game.offers ?? [];
  const resolved = resolveGamePricing(game);

  if (resolved.activeOffers.length > 0 && !resolved.isDelisted) {
    return {
      offersToShow: resolved.activeOffers,
      cheapestOffer: resolved.cheapestOffer,
      pricedOfferCount: resolved.pricedActiveOffers.length,
      hasExcludedDelisted: offers.some((o) => !isActiveOnsaleOffer(o)),
      allDelisted: false,
    };
  }

  return {
    offersToShow: sortOffersCheapestFirst(offers),
    cheapestOffer: null,
    pricedOfferCount: 0,
    hasExcludedDelisted: false,
    allDelisted: resolved.isDelisted,
  };
}

export function isEffectivelyDelisted(game: PricingGameInput): boolean {
  return resolveGamePricing(game).isDelisted;
}

export function isEffectivelyPhysicalOnly(game: PricingGameInput): boolean {
  return resolveGamePricing(game).physicalOnly;
}

export function getEffectivePriceUsd(game: PricingGameInput): number | null {
  return resolveGamePricing(game).effectivePriceUsd;
}

export function getEffectiveDiscountPct(game: PricingGameInput): number {
  return resolveGamePricing(game).effectiveDiscountPct;
}
