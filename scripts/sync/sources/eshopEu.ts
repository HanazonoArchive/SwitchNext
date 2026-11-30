import { getEuRecentDateWindow, getReleaseYearCeiling } from "../dateBounds";
import {
  backfillMissingPricesFromNintendoApi,
  convertToUsd,
  extractProductCodeCore,
  type FxRates,
  type NormalizedEshopItem,
} from "./fx";

export interface EuSolrDoc {
  fs_id: string;
  title: string;
  title_master_s?: string;
  url?: string;
  nsuid_txt?: string[];
  product_code_txt?: string[];
  application_id_s?: string;
  publisher?: string;
  pretty_game_categories_txt?: string[];
  language_availability?: string[];
  demo_availability?: boolean;
  physical_version_b?: boolean;
  digital_version_b?: boolean;
  eshop_removed_b?: boolean;
  ns2_compatibility_status_i?: number;
  downloads_rank_i?: number;
  price_regular_f?: number;
  price_lowest_f?: number;
  price_discount_percentage_f?: number;
  price_has_discount_b?: boolean;
  dates_released_dts?: string[];
  excerpt?: string;
  image_url?: string;
  image_url_sq_s?: string;
  image_url_h2x1_s?: string;
  system_names_txt?: string[];
  playable_on_txt?: string[];
  system_type?: string[];
  players_to?: number;
}

export function convertEuSolrDoc(d: EuSolrDoc, fx: FxRates): NormalizedEshopItem {
  const langs = (d.language_availability ?? [])
    .flatMap((l) => l.split(","))
    .map((l) => l.trim().toLowerCase())
    .filter(Boolean);
  const reg =
    typeof d.price_regular_f === "number" &&
    Number.isFinite(d.price_regular_f) &&
    d.price_regular_f >= 0
      ? d.price_regular_f
      : null;
  const low =
    d.price_has_discount_b &&
    typeof d.price_lowest_f === "number" &&
    Number.isFinite(d.price_lowest_f) &&
    d.price_lowest_f >= 0 &&
    (reg === null || d.price_lowest_f < reg)
      ? d.price_lowest_f
      : null;
  const effective = low ?? reg;
  const hasValidEuPrice = effective !== null;
  const isRemoved = Boolean(d.eshop_removed_b);
  const disc =
    reg !== null && reg > 0 && low !== null && low < reg
      ? Math.round(((reg - low) / reg) * 100)
      : 0;
  const yearMatch = d.dates_released_dts?.[0]?.match(/^(\d{4})/);
  const parsedYear = yearMatch ? Number(yearMatch[1]) : null;
  const releaseYearCeiling = getReleaseYearCeiling();
  const releaseYear =
    parsedYear && parsedYear >= 1980 && parsedYear <= releaseYearCeiling
      ? parsedYear
      : null;
  const productCode = d.product_code_txt?.[0] ?? null;

  const playsSwitch2 =
    (d.playable_on_txt ?? []).some((p) => p.includes("BEE")) ||
    (d.system_type ?? []).some((s) => s.includes("nintendoswitch2"));
  const playsSwitch1 =
    (d.playable_on_txt ?? []).some((p) => p.includes("HAC")) ||
    (d.system_type ?? []).some(
      (s) => s.includes("nintendoswitch_") || s === "nintendoswitch"
    );

  return {
    region: "EU",
    title: d.title,
    masterTitle: d.title_master_s || d.title,
    nsuid: d.nsuid_txt?.[0] ?? null,
    productCode,
    productCodeCore: extractProductCodeCore(productCode),
    applicationId: d.application_id_s ?? null,
    publisher: d.publisher ?? null,
    genres: d.pretty_game_categories_txt ?? [],
    supportedLanguages: langs,
    supportsEnglish:
      langs.length === 0 || langs.includes("english") || langs.includes("en"),
    hasDemo: Boolean(d.demo_availability),
    hasPhysical: Boolean(d.physical_version_b),
    digitalVersion: (d.digital_version_b ?? true) || (hasValidEuPrice && !isRemoved),
    isDelisted:
      isRemoved ||
      (d.digital_version_b === false && Boolean(d.physical_version_b) && !hasValidEuPrice),
    isDlc: false,
    isSwitch2: playsSwitch2 && !playsSwitch1,
    hasSwitch2Upgrade: (d.ns2_compatibility_status_i ?? 0) >= 2,
    ns2CompatibilityCode: d.ns2_compatibility_status_i ?? null,
    releaseYear,
    popularityRank: d.downloads_rank_i ?? null,
    currency: "GBP",
    regularPrice: reg,
    salePrice: low,
    priceUsdEquiv: convertToUsd(effective, "GBP", fx),
    discountPct: disc,
    eshopUrl: d.url ? `https://www.nintendo.com${d.url}` : null,
    coverUrl: d.image_url_h2x1_s || d.image_url || d.image_url_sq_s || null,
    excerpt: d.excerpt ?? null,
  };
}

async function fetchEuSolrPageRange(
  fq: string,
  sort: string,
  maxItems: number
): Promise<EuSolrDoc[]> {
  const docsOut: EuSolrDoc[] = [];
  const pageSize = 250;
  for (let start = 0; start < maxItems; start += pageSize) {
    const rows = Math.min(pageSize, maxItems - start);
    const url = `https://searching.nintendo-europe.com/en/select?q=*&fq=${encodeURIComponent(
      fq
    )}&sort=${encodeURIComponent(sort)}&start=${start}&rows=${rows}&wt=json`;
    const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
    if (!res.ok) break;
    const json = (await res.json()) as {
      response?: { docs?: EuSolrDoc[] };
    };
    const docs = json.response?.docs ?? [];
    if (docs.length === 0) break;
    docsOut.push(...docs);
    if (docs.length < rows) break;
  }
  return docsOut;
}

/**
 * Builds the Solr filter query for recent EU releases across a rolling [now - 2y, now + 1y] window.
 */
export function buildEuRecentSolrFq(now = new Date()): string {
  const { fromIso, toIso } = getEuRecentDateWindow(now);
  return `type:GAME AND system_type:nintendoswitch* AND dates_released_dts:[${fromIso} TO ${toIso}]`;
}

export async function fetchEuEshopCatalog(
  fx: FxRates,
  limit = 2500
): Promise<NormalizedEshopItem[]> {
  const seenFsIds = new Set<string>();
  const items: NormalizedEshopItem[] = [];

  try {
    const [popularDocs, recentDocs] = await Promise.all([
      fetchEuSolrPageRange(
        "type:GAME AND system_type:nintendoswitch*",
        "downloads_rank_i asc",
        limit
      ),
      fetchEuSolrPageRange(
        buildEuRecentSolrFq(),
        "dates_released_dts desc",
        Math.min(1250, limit)
      ),
    ]);

    for (const d of [...recentDocs, ...popularDocs]) {
      if (d.fs_id && seenFsIds.has(d.fs_id)) continue;
      if (d.fs_id) seenFsIds.add(d.fs_id);
      items.push(convertEuSolrDoc(d, fx));
    }

    await backfillMissingPricesFromNintendoApi({
      items,
      country: "GB",
      lang: "en",
      currency: "GBP",
      fx,
      includeDelistedTargets: false,
      verifyMissingAndDiscounted: true,
      maxItems: 450,
    });
  } catch (err) {
    console.warn("[eShop EU] Non-fatal fetch warning:", err);
  }

  return items;
}
