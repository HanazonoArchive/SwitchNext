import { sanitizeEnglishTags } from "../../../src/lib/tags";
import { getReleaseYearCeiling } from "../dateBounds";
import {
  backfillMissingPricesFromNintendoApi,
  convertToUsd,
  extractProductCodeCore,
  type FxRates,
  type NormalizedEshopItem,
} from "./fx";

export interface JpSearchItem {
  id: string;
  nsuid?: string;
  title: string;
  titlek?: string;
  text?: string;
  url?: string | null;
  /**
   * 5-character Nintendo product code (e.g. `BWMRA`).
   * Note: `search.nintendo.jp` does not expose `application_id`.
   */
  icode?: string;
  hard?: string;
  sform?: string;
  sctg?: string;
  genre?: string[] | string | null;
  tag_name?: string[] | string | null;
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

/**
 * Maps Japanese eShop `genre` and `tag_name` fields into canonical English genre
 * tags via `sanitizeEnglishTags` so JP listings contribute a non-empty taste vector.
 */
export function mapJpGenresToEnglish(
  genre?: string[] | string | null,
  tagName?: string[] | string | null
): string[] {
  const splitValues = (raw?: string[] | string | null): string[] => {
    if (Array.isArray(raw)) return raw;
    if (typeof raw === "string") return raw.split(/[,、]/);
    return [];
  };
  return sanitizeEnglishTags([
    ...splitValues(genre),
    ...splitValues(tagName),
  ]).slice(0, 6);
}

export const JP_HARDWARE_SWITCH1 = "1_HAC";
export const JP_HARDWARE_SWITCH2 = "05_BEE";

export function convertJpRow(r: JpSearchItem, fx: FxRates): NormalizedEshopItem {
  const reg = typeof r.price === "number" && Number.isFinite(r.price) && r.price >= 0 ? r.price : null;
  const curr =
    typeof r.current_price === "number" && Number.isFinite(r.current_price) && r.current_price >= 0
      ? r.current_price
      : null;
  const onSale =
    r.sale_flg === "1" && curr !== null && reg !== null && curr < reg;
  const rawDisc = r.drate?.[0] ? Math.round(Number(r.drate[0]) || 0) : 0;
  const disc = onSale
    ? rawDisc > 0
      ? rawDisc
      : Math.round(((reg - curr) / reg) * 100)
    : 0;
  const langsRaw = Array.isArray(r.lang)
    ? r.lang
    : typeof r.lang === "string"
      ? r.lang.split(",")
      : [];
  const langs = langsRaw.map((l) => l.trim().toLowerCase()).filter(Boolean);
  const yearMatch = r.sdate?.match(/^(\d{4})/);
  const parsedYear = yearMatch ? Number(yearMatch[1]) : null;
  const releaseYearCeiling = getReleaseYearCeiling();
  const releaseYear =
    parsedYear && parsedYear >= 1980 && parsedYear <= releaseYearCeiling
      ? parsedYear
      : null;
  const isSwitch2Hardware = r.hard === JP_HARDWARE_SWITCH2;

  return {
    region: "JP",
    title: r.title,
    masterTitle: r.title,
    nsuid: r.nsuid ?? r.id ?? null,
    productCode: r.icode ?? null,
    productCodeCore: extractProductCodeCore(r.icode),
    applicationId: null,
    publisher: r.maker ?? null,
    genres: mapJpGenresToEnglish(r.genre, r.tag_name),
    supportedLanguages: langs,
    supportsEnglish: langs.some((l) => isEnglishLangTag(l)),
    hasDemo: false,
    hasPhysical: Boolean(r.sform && r.sform.includes("PKG")),
    digitalVersion: true,
    isDelisted: r.ssitu === "not_for_sale",
    isDlc: false,
    isSwitch2: isSwitch2Hardware,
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
    const fetchSort = async (
      optHard: string,
      sortParam: string,
      maxItems: number,
      extraQuery = ""
    ) => {
      const maxPages = Math.ceil(maxItems / pageSize);
      for (let page = 1; page <= maxPages; page++) {
        const url = `https://search.nintendo.jp/nintendo_soft/search.json?opt_hard%5B%5D=${encodeURIComponent(
          optHard
        )}&opt_sctg%5B%5D=dl_soft${extraQuery}&limit=${pageSize}&page=${page}&sort=${encodeURIComponent(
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

    const scoreCap = Math.min(limit, 1400);
    const onsaleCap = Math.min(limit, 1100);
    const sodateCap = Math.min(Math.max(400, Math.floor(limit * 0.4)), 900);
    const sw2Cap = Math.min(limit, 500);
    await Promise.all([
      fetchSort(JP_HARDWARE_SWITCH1, "score desc", scoreCap),
      fetchSort(
        JP_HARDWARE_SWITCH1,
        "score desc",
        onsaleCap,
        "&opt_ssitu%5B%5D=onsale"
      ),
      fetchSort(JP_HARDWARE_SWITCH1, "sodate desc", sodateCap),
      fetchSort(JP_HARDWARE_SWITCH2, "score desc", sw2Cap),
      fetchSort(JP_HARDWARE_SWITCH2, "sodate desc", Math.min(sw2Cap, 400)),
    ]);

    const missingLangItems = items
      .filter((item) => item.supportedLanguages.length === 0 && item.eshopUrl)
      .slice(0, 60);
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

    await backfillMissingPricesFromNintendoApi({
      items,
      country: "JP",
      lang: "ja",
      currency: "JPY",
      fx,
      includeDelistedTargets: false,
      verifyMissingAndDiscounted: true,
      maxItems: 300,
    });
  } catch (err) {
    console.warn("[eShop JP] Non-fatal fetch warning:", err);
  }

  return items;
}
