export interface EshopCountry {
  countryCode: string;
  countryName: string;
  currency: string;
}

/**
 * Countries/territories with an official dedicated Nintendo Switch eShop storefront.
 * Countries without a dedicated eShop are intentionally excluded.
 * United States (USD) is placed first as the default; the remaining entries are
 * sorted alphabetically by country name.
 */
export const ESHOP_COUNTRIES: readonly EshopCountry[] = [
  { countryCode: "US", countryName: "United States", currency: "USD" },
  { countryCode: "AR", countryName: "Argentina", currency: "ARS" },
  { countryCode: "AU", countryName: "Australia", currency: "AUD" },
  { countryCode: "AT", countryName: "Austria", currency: "EUR" },
  { countryCode: "BE", countryName: "Belgium", currency: "EUR" },
  { countryCode: "BR", countryName: "Brazil", currency: "BRL" },
  { countryCode: "BG", countryName: "Bulgaria", currency: "EUR" },
  { countryCode: "CA", countryName: "Canada", currency: "CAD" },
  { countryCode: "CL", countryName: "Chile", currency: "CLP" },
  { countryCode: "CO", countryName: "Colombia", currency: "COP" },
  { countryCode: "HR", countryName: "Croatia", currency: "EUR" },
  { countryCode: "CY", countryName: "Cyprus", currency: "EUR" },
  { countryCode: "CZ", countryName: "Czechia", currency: "CZK" },
  { countryCode: "DK", countryName: "Denmark", currency: "DKK" },
  { countryCode: "EE", countryName: "Estonia", currency: "EUR" },
  { countryCode: "FI", countryName: "Finland", currency: "EUR" },
  { countryCode: "FR", countryName: "France", currency: "EUR" },
  { countryCode: "DE", countryName: "Germany", currency: "EUR" },
  { countryCode: "GR", countryName: "Greece", currency: "EUR" },
  { countryCode: "HK", countryName: "Hong Kong", currency: "HKD" },
  { countryCode: "HU", countryName: "Hungary", currency: "HUF" },
  { countryCode: "IE", countryName: "Ireland", currency: "EUR" },
  { countryCode: "IT", countryName: "Italy", currency: "EUR" },
  { countryCode: "JP", countryName: "Japan", currency: "JPY" },
  { countryCode: "LV", countryName: "Latvia", currency: "EUR" },
  { countryCode: "LT", countryName: "Lithuania", currency: "EUR" },
  { countryCode: "LU", countryName: "Luxembourg", currency: "EUR" },
  { countryCode: "MY", countryName: "Malaysia", currency: "MYR" },
  { countryCode: "MT", countryName: "Malta", currency: "EUR" },
  { countryCode: "MX", countryName: "Mexico", currency: "MXN" },
  { countryCode: "NL", countryName: "Netherlands", currency: "EUR" },
  { countryCode: "NZ", countryName: "New Zealand", currency: "NZD" },
  { countryCode: "NO", countryName: "Norway", currency: "NOK" },
  { countryCode: "PE", countryName: "Peru", currency: "PEN" },
  { countryCode: "PH", countryName: "Philippines", currency: "PHP" },
  { countryCode: "PL", countryName: "Poland", currency: "PLN" },
  { countryCode: "PT", countryName: "Portugal", currency: "EUR" },
  { countryCode: "RO", countryName: "Romania", currency: "RON" },
  { countryCode: "SG", countryName: "Singapore", currency: "SGD" },
  { countryCode: "SK", countryName: "Slovakia", currency: "EUR" },
  { countryCode: "SI", countryName: "Slovenia", currency: "EUR" },
  { countryCode: "ZA", countryName: "South Africa", currency: "ZAR" },
  { countryCode: "KR", countryName: "South Korea", currency: "KRW" },
  { countryCode: "ES", countryName: "Spain", currency: "EUR" },
  { countryCode: "SE", countryName: "Sweden", currency: "SEK" },
  { countryCode: "CH", countryName: "Switzerland", currency: "CHF" },
  { countryCode: "TW", countryName: "Taiwan", currency: "TWD" },
  { countryCode: "TH", countryName: "Thailand", currency: "THB" },
  { countryCode: "GB", countryName: "United Kingdom", currency: "GBP" },
];

export const DEFAULT_COUNTRY_CODE = "US";

/** Fallback rates (USD base) used only if the live FX API is unreachable. */
export const DEFAULT_USD_FX_RATES: Record<string, number> = {
  USD: 1,
  ARS: 1050,
  AUD: 1.54,
  BRL: 5.8,
  CAD: 1.4,
  CHF: 0.88,
  CLP: 970,
  COP: 4300,
  CZK: 23.8,
  DKK: 7.0,
  EUR: 0.92,
  GBP: 0.79,
  HKD: 7.78,
  HUF: 385,
  JPY: 152,
  KRW: 1400,
  MXN: 20.3,
  MYR: 4.45,
  NOK: 11.0,
  NZD: 1.69,
  PEN: 3.75,
  PHP: 58.5,
  PLN: 4.05,
  RON: 4.6,
  SEK: 10.9,
  SGD: 1.34,
  THB: 34.5,
  TWD: 32.5,
  ZAR: 18.1,
};

export const ESHOP_CURRENCY_CODES: readonly string[] = Array.from(
  new Set(ESHOP_COUNTRIES.map((c) => c.currency))
);

const ZERO_DECIMAL_CURRENCIES = new Set(["JPY", "KRW", "CLP", "HUF"]);

const COUNTRY_BY_CODE = new Map(
  ESHOP_COUNTRIES.map((c) => [c.countryCode, c])
);

const CURRENCY_PREFIX_OVERRIDES: Record<string, string> = {
  ARS: "ARS ",
  CLP: "CLP ",
  COP: "COP ",
  MYR: "RM",
  SGD: "S$",
  PEN: "S/",
  PLN: "zł",
  CZK: "Kč",
  HUF: "Ft",
  RON: "RON ",
  CHF: "CHF ",
  NOK: "NOK ",
  SEK: "SEK ",
  DKK: "DKK ",
  ZAR: "R",
  THB: "฿",
};

export function getEshopCountry(countryCode: string | null | undefined): EshopCountry {
  if (countryCode) {
    const exact = COUNTRY_BY_CODE.get(countryCode.toUpperCase());
    if (exact) return exact;
  }
  return ESHOP_COUNTRIES[0];
}

export function isValidEshopCountryCode(countryCode: string | null | undefined): boolean {
  return Boolean(countryCode && COUNTRY_BY_CODE.has(countryCode.toUpperCase()));
}

export function convertUsdAmount(
  usdAmount: number,
  currency: string,
  rates: Record<string, number>
): number {
  const rate =
    currency === "USD"
      ? 1
      : rates[currency] ?? DEFAULT_USD_FX_RATES[currency] ?? 1;
  return usdAmount * rate;
}

export function formatCurrencyAmount(
  amount: number | null | undefined,
  currency: string
): string {
  if (amount == null || !Number.isFinite(amount)) return "—";
  const decimals = ZERO_DECIMAL_CURRENCIES.has(currency) ? 0 : 2;

  const prefix = CURRENCY_PREFIX_OVERRIDES[currency];
  if (prefix) {
    const formattedNumber = new Intl.NumberFormat("en-US", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(decimals === 0 ? Math.round(amount) : amount);
    return prefix.endsWith(" ") ||
      prefix === "S$" ||
      prefix === "RM" ||
      prefix === "S/" ||
      prefix === "R" ||
      prefix === "฿"
      ? `${prefix}${formattedNumber}`
      : `${formattedNumber} ${prefix}`;
  }

  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      currencyDisplay: "symbol",
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(decimals === 0 ? Math.round(amount) : amount);
  } catch {
    return `${currency} ${amount.toFixed(decimals)}`;
  }
}

export function formatPriceFromUsd(
  usdAmount: number | null | undefined,
  countryCode: string,
  rates: Record<string, number>
): string {
  if (usdAmount == null || !Number.isFinite(usdAmount)) return "—";
  const { currency } = getEshopCountry(countryCode);
  const converted = convertUsdAmount(usdAmount, currency, rates);
  return formatCurrencyAmount(converted, currency);
}
