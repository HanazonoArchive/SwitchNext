import { getGamesAmerica, type GameUS } from "nintendo-switch-eshop";
import type { RegionCode } from "../../../src/lib/types";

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

export interface JpSearchItem {
  id: string;
  nsuid?: string;
  title: string;
  titlek?: string;
  text?: string;
  url?: string | null;
  icode?: string;
  hard?: string;
  sform?: string;
  sctg?: string;
  maker?: string;
  price?: number | null;
  current_price?: number | null;
  sale_flg?: string;
  drate?: string[];
  sdate?: string;
  ssitu?: string;
  lang?: string[] | string | null;
  nso?: string | null;
  upgrade?: number;
  score?: number;
  iurl?: string;
}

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

export function extractProductCodeCore(code: string | null | undefined): string | null {
  if (!code) return null;
  const clean = code.trim().toUpperCase();
  // Nintendo Switch product codes are typically HAC-P-XXXX / HACAXXXX / 5-char JP icode
  const hacMatch = clean.match(/HAC[A-Z]?([A-Z0-9]{4})/);
  if (hacMatch) return hacMatch[1];
  if (clean.length >= 4 && clean.length <= 6) return clean.slice(0, 4);
  return null;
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

    const sorted = [...allRaw].filter(isRealGame).sort((a, b) => {
      const aSw2 = (a.platform ?? "").toLowerCase().includes("switch 2") ? 1 : 0;
      const bSw2 = (b.platform ?? "").toLowerCase().includes("switch 2") ? 1 : 0;
      if (bSw2 !== aSw2) return bSw2 - aSw2;
      const aYear = Number(a.releaseDateDisplay?.match(/\b(20\d{2})\b/)?.[1] ?? 0);
      const bYear = Number(b.releaseDateDisplay?.match(/\b(20\d{2})\b/)?.[1] ?? 0);
      if (bYear !== aYear) return bYear - aYear;
      const aPrice = typeof a.msrp === "number" && a.msrp >= 4.99 ? 1 : 0;
      const bPrice = typeof b.msrp === "number" && b.msrp >= 4.99 ? 1 : 0;
      if (bPrice !== aPrice) return bPrice - aPrice;
      return (b.description ? 1 : 0) - (a.description ? 1 : 0);
    });

    return sorted.slice(0, limit).map((g) => {
      const reg = typeof g.msrp === "number" ? g.msrp : null;
      const sale = typeof g.salePrice === "number" ? g.salePrice : null;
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
        releaseYear: parsedYear && parsedYear <= 2027 ? parsedYear : null,
        popularityRank: null,
        currency: "USD",
        regularPrice: reg,
        salePrice: sale,
        priceUsdEquiv: convertToUsd(effective, "USD", fx),
        discountPct: disc,
        eshopUrl: g.url ? `https://www.nintendo.com${g.url}` : null,
        coverUrl: g.horizontalHeaderImage || g.boxart || null,
        excerpt: g.description ?? null,
      };
    });
  } catch (err) {
    console.warn("[eShop US] Non-fatal fetch warning:", err);
    return [];
  }
}

function convertEuSolrDoc(d: EuSolrDoc, fx: FxRates): NormalizedEshopItem {
  const langs = (d.language_availability ?? [])
    .flatMap((l) => l.split(","))
    .map((l) => l.trim().toLowerCase())
    .filter(Boolean);
  const reg = typeof d.price_regular_f === "number" ? d.price_regular_f : null;
  const low =
    d.price_has_discount_b && typeof d.price_lowest_f === "number"
      ? d.price_lowest_f
      : null;
  const effective = low ?? reg;
  const yearMatch = d.dates_released_dts?.[0]?.match(/^(\d{4})/);
  const parsedYear = yearMatch ? Number(yearMatch[1]) : null;
  const releaseYear =
    parsedYear && parsedYear >= 1980 && parsedYear <= 2027 ? parsedYear : null;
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
    digitalVersion: d.digital_version_b ?? true,
    isDelisted:
      Boolean(d.eshop_removed_b) ||
      (d.digital_version_b === false && Boolean(d.physical_version_b)),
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
    discountPct: Math.round(d.price_discount_percentage_f ?? 0),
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
        "type:GAME AND system_type:nintendoswitch* AND dates_released_dts:[2024-01-01T00:00:00Z TO 2026-12-31T23:59:59Z]",
        "dates_released_dts desc",
        Math.min(1250, limit)
      ),
    ]);

    for (const d of [...recentDocs, ...popularDocs]) {
      if (d.fs_id && seenFsIds.has(d.fs_id)) continue;
      if (d.fs_id) seenFsIds.add(d.fs_id);
      items.push(convertEuSolrDoc(d, fx));
    }
  } catch (err) {
    console.warn("[eShop EU] Non-fatal fetch warning:", err);
  }

  return items;
}

const STORE_JP_LANG_MAP: Record<string, string> = {
  日本語: "ja",
  英語: "en",
  フランス語: "fr",
  ドイツ語: "de",
  イタリア語: "it",
  スペイン語: "es",
  ポルトガル語: "pt",
  オランダ語: "nl",
  ロシア語: "ru",
  韓国語: "ko",
  "中国語 (簡体字)": "zh_cn",
  "中国語 (繁体字)": "zh_tw",
  ポーランド語: "pl",
};

export function isEnglishLangTag(tag: string): boolean {
  const norm = tag.trim().toLowerCase();
  return /^(en|en[_-](us|gb|au|ca|uk)|english|eng|英語)$/.test(norm);
}

export function isJpDlcOrAddonBundleTitle(title: string): boolean {
  const lower = title.toLowerCase();
  return (
    lower.includes("season pass") ||
    lower.includes("expansion pass") ||
    lower.includes("upgrade pack") ||
    lower.includes("complete dlc") ||
    /\bdlc\b/.test(lower) ||
    title.includes("シーズンパス") ||
    title.includes("エキスパンション・パス") ||
    title.includes("追加パック") ||
    /追加.*パック/.test(title) ||
    title.includes("アップグレード") ||
    title.includes("ソングコレクション")
  );
}

function parseStoreJpLanguagesHtml(html: string): string[] {
  const m = html.match(/対応言語<\/th>\s*<td[^>]*>([\s\S]*?)<\/td>/);
  if (!m) return [];
  const mainText = m[1]
    .replace(/Nintendo Switch 2[\s\S]*$/i, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const out: string[] = [];
  for (const part of mainText.split(/[,、]/)) {
    const clean = part.trim();
    if (!clean) continue;
    const mapped = STORE_JP_LANG_MAP[clean];
    if (mapped) {
      if (!out.includes(mapped)) out.push(mapped);
    } else if (isEnglishLangTag(clean) || clean.includes("英語")) {
      if (!out.includes("en")) out.push("en");
    } else if (clean.includes("日本語")) {
      if (!out.includes("ja")) out.push("ja");
    }
  }
  return out;
}

function convertJpRow(r: JpSearchItem, fx: FxRates): NormalizedEshopItem {
  const reg = typeof r.price === "number" ? r.price : null;
  const curr = typeof r.current_price === "number" ? r.current_price : null;
  const onSale =
    r.sale_flg === "1" && curr !== null && reg !== null && curr < reg;
  const disc = r.drate?.[0] ? Math.round(Number(r.drate[0]) || 0) : 0;
  const langsRaw = Array.isArray(r.lang)
    ? r.lang
    : typeof r.lang === "string"
      ? r.lang.split(",")
      : [];
  const langs = langsRaw.map((l) => l.trim().toLowerCase()).filter(Boolean);
  const yearMatch = r.sdate?.match(/^(\d{4})/);
  const parsedYear = yearMatch ? Number(yearMatch[1]) : null;
  const releaseYear =
    parsedYear && parsedYear >= 1980 && parsedYear <= 2027 ? parsedYear : null;

  return {
    region: "JP",
    title: r.title,
    masterTitle: r.title,
    nsuid: r.nsuid ?? r.id ?? null,
    productCode: r.icode ?? null,
    productCodeCore: extractProductCodeCore(r.icode),
    applicationId: null,
    publisher: r.maker ?? null,
    genres: [],
    supportedLanguages: langs,
    supportsEnglish: langs.some((l) => isEnglishLangTag(l)),
    hasDemo: false,
    hasPhysical: r.sform === "PKG" || r.sform === "DL_PKG",
    digitalVersion: true,
    isDelisted: r.ssitu === "not_for_sale",
    isDlc: false,
    isSwitch2: false,
    hasSwitch2Upgrade: (r.upgrade ?? 0) > 0,
    ns2CompatibilityCode: null,
    releaseYear,
    popularityRank: null,
    currency: "JPY",
    regularPrice: reg,
    salePrice: onSale ? curr : null,
    priceUsdEquiv: convertToUsd(onSale ? curr : reg, "JPY", fx),
    discountPct: disc,
    eshopUrl: r.nsuid
      ? `https://store-jp.nintendo.com/item/software/D${r.nsuid}`
      : null,
    coverUrl: r.iurl
      ? `https://img-eshop.cdn.nintendo.net/i/${r.iurl}.jpg`
      : null,
    excerpt: r.text ?? null,
  };
}

export async function fetchJpEshopCatalog(
  fx: FxRates,
  limit = 1000
): Promise<NormalizedEshopItem[]> {
  const seenKeys = new Set<string>();
  const items: NormalizedEshopItem[] = [];
  const pageSize = 100;

  try {
    const fetchSort = async (sortParam: string, maxItems: number) => {
      const maxPages = Math.ceil(maxItems / pageSize);
      for (let page = 1; page <= maxPages; page++) {
        const url = `https://search.nintendo.jp/nintendo_soft/search.json?opt_hard%5B%5D=1_HAC&limit=${pageSize}&page=${page}&sort=${encodeURIComponent(
          sortParam
        )}`;
        const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
        if (!res.ok) break;
        const json = (await res.json()) as {
          result?: { items?: JpSearchItem[] };
        };
        const rows = json.result?.items ?? [];
        if (rows.length === 0) break;

        for (const r of rows) {
          if (
            r.sctg === "aoc" ||
            r.sform === "DLC" ||
            r.sform === "DL_DLC" ||
            isJpDlcOrAddonBundleTitle(r.title)
          ) {
            continue;
          }
          const key = r.nsuid || r.id || r.title;
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
          items.push(convertJpRow(r, fx));
        }
        if (rows.length < pageSize) break;
      }
    };

    const scoreCap = Math.min(limit, 600);
    const recentCap = Math.min(Math.max(300, Math.floor(limit * 0.4)), 500);
    await Promise.all([
      fetchSort("score desc", scoreCap),
      fetchSort("sdate desc", recentCap),
    ]);

    // search.nintendo.jp leaves lang as null on bundles (e.g., 7007...); verify via store-jp page
    const missingLangItems = items.filter(
      (item) => item.supportedLanguages.length === 0 && item.eshopUrl
    );
    for (let i = 0; i < missingLangItems.length; i += 10) {
      const batch = missingLangItems.slice(i, i + 10);
      await Promise.all(
        batch.map(async (item) => {
          if (!item.eshopUrl) return;
          try {
            const res = await fetch(item.eshopUrl, {
              headers: { "User-Agent": "Mozilla/5.0" },
              signal: AbortSignal.timeout(6000),
            });
            if (!res.ok) return;
            const html = await res.text();
            const parsedLangs = parseStoreJpLanguagesHtml(html);
            if (parsedLangs.length > 0) {
              item.supportedLanguages = parsedLangs;
              item.supportsEnglish = parsedLangs.some((l) => isEnglishLangTag(l));
            }
          } catch {
            // Non-fatal fallback timeout
          }
        })
      );
    }
  } catch (err) {
    console.warn("[eShop JP] Non-fatal fetch warning:", err);
  }

  return items;
}
