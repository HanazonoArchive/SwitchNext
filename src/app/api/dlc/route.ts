import { getCachedJson, setCachedJson } from "@/lib/rateLimit";
import type { DlcItem } from "@/lib/types";

interface EuDlcSolrDoc {
  fs_id?: string;
  title?: string;
  related_game_id_s?: string;
  related_game_title_s?: string;
  price_regular_f?: number;
  price_lowest_f?: number;
  price_has_discount_b?: boolean;
  price_discount_percentage_f?: number;
  pretty_date_s?: string;
  dates_released_dts?: string[];
  url?: string;
  excerpt?: string;
  nsuid_txt?: string[];
}

interface JpDlcSearchItem {
  id?: string;
  nsuid?: string;
  title?: string;
  sctg?: string;
  sform?: string;
  price?: number | string;
  current_price?: number | string;
  sale_flg?: string;
  drate?: string[];
  sdate?: string;
  text?: string;
}

const GBP_TO_USD_FALLBACK = 1.27;
const JPY_TO_USD_FALLBACK = 0.0067;

export function normalizeGameTitle(raw: string): string {
  return raw
    .replace(/[™®©]/g, "")
    .replace(/&/g, " and ")
    .toLowerCase()
    .replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9faf]+/g, " ")
    .trim();
}

function stripTitleNoise(title: string): string {
  return title
    .replace(/[™®©]/g, "")
    .replace(/\s*\([^)]*[\u3040-\u30ff\u4e00-\u9faf][^)]*\)\s*$/, "")
    .trim();
}

function extractJapaneseSubtitle(title: string): string | null {
  const match = title.match(/\(([^)]*[\u3040-\u30ff\u4e00-\u9faf][^)]*)\)/);
  if (match?.[1]) return match[1].trim();
  if (/[\u3040-\u30ff\u4e00-\u9faf]/.test(title)) return title.trim();
  return null;
}

function extractEuFsId(url: string | null): string | null {
  if (!url) return null;
  const match = url.match(/-(\d{6,})(?:\.html)?(?:[?#]|$)/);
  return match?.[1] ?? null;
}

function formatGbp(price: number | null): string | null {
  if (price === null || !Number.isFinite(price)) return null;
  if (price === 0) return "Free";
  return `£${price.toFixed(2)}`;
}

function formatJpy(price: number | null): string | null {
  if (price === null || !Number.isFinite(price)) return null;
  if (price === 0) return "Free";
  return `¥${Math.round(price).toLocaleString("en-US")}`;
}

async function fetchEuSolrDocs(query: string, fq: string, rows = 40): Promise<EuDlcSolrDoc[]> {
  const url = `https://searching.nintendo-europe.com/en/select?q=${encodeURIComponent(
    query
  )}&fq=${encodeURIComponent(fq)}&rows=${rows}&wt=json`;
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) return [];
  const data = (await res.json()) as {
    response?: { docs?: EuDlcSolrDoc[] };
  };
  return data.response?.docs ?? [];
}

function mapEuDocToDlcItem(d: EuDlcSolrDoc): DlcItem | null {
  const title = d.title?.trim();
  if (!title) return null;

  const reg = typeof d.price_regular_f === "number" ? d.price_regular_f : null;
  const low =
    d.price_has_discount_b && typeof d.price_lowest_f === "number"
      ? d.price_lowest_f
      : typeof d.price_lowest_f === "number" && reg === null
        ? d.price_lowest_f
        : null;
  const effective = low ?? reg;
  const disc = Math.round(d.price_discount_percentage_f ?? 0);
  const isoDate = d.dates_released_dts?.[0]?.slice(0, 10) ?? null;

  return {
    id: d.fs_id || d.nsuid_txt?.[0] || `eu-${normalizeGameTitle(title)}`,
    title,
    region: "EU",
    releaseDate: d.pretty_date_s || isoDate || null,
    regularPriceUsd:
      reg !== null ? Math.round(reg * GBP_TO_USD_FALLBACK * 100) / 100 : null,
    currentPriceUsd:
      effective !== null
        ? Math.round(effective * GBP_TO_USD_FALLBACK * 100) / 100
        : null,
    discountPct: disc,
    priceFormatted: formatGbp(effective),
    eshopUrl: d.url ? `https://www.nintendo.com${d.url}` : null,
    excerpt: d.excerpt?.trim() || null,
  };
}

async function fetchEuDlcs(title: string, euUrl: string | null): Promise<DlcItem[]> {
  const cleanTitle = stripTitleNoise(title);
  const normClean = normalizeGameTitle(cleanTitle);
  let euFsId = extractEuFsId(euUrl);

  const matchesDoc = (d: EuDlcSolrDoc): boolean => {
    if (euFsId && d.related_game_id_s === euFsId) return true;
    const relatedNorm = normalizeGameTitle(d.related_game_title_s ?? "");
    return Boolean(relatedNorm && normClean && relatedNorm === normClean);
  };

  let docs: EuDlcSolrDoc[] = [];

  if (euFsId) {
    docs = (
      await fetchEuSolrDocs(`related_game_id_s:${euFsId}`, "type:DLC", 40)
    ).filter(matchesDoc);
  }

  if (docs.length === 0 && cleanTitle) {
    if (!euFsId) {
      const gameDocs = await fetchEuSolrDocs(cleanTitle, "type:GAME", 5);
      const exactGame = gameDocs.find(
        (g) => normalizeGameTitle(g.title ?? "") === normClean
      );
      if (exactGame?.fs_id) {
        euFsId = exactGame.fs_id;
        docs = (
          await fetchEuSolrDocs(`related_game_id_s:${euFsId}`, "type:DLC", 40)
        ).filter(matchesDoc);
      }
    }

    if (docs.length === 0) {
      const searched = await fetchEuSolrDocs(cleanTitle, "type:DLC", 40);
      docs = searched.filter(matchesDoc);
    }
  }

  const out: DlcItem[] = [];
  const seen = new Set<string>();
  for (const d of docs) {
    const mapped = mapEuDocToDlcItem(d);
    if (!mapped) continue;
    const key = normalizeGameTitle(mapped.title);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(mapped);
  }
  return out;
}

async function fetchJpDlcs(title: string): Promise<DlcItem[]> {
  const jpQuery = extractJapaneseSubtitle(title) ?? stripTitleNoise(title);
  if (!jpQuery) return [];
  const normQuery = normalizeGameTitle(jpQuery);

  const url = `https://search.nintendo.jp/nintendo_soft/search.json?q=${encodeURIComponent(
    jpQuery
  )}&limit=30`;
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) return [];
  const data = (await res.json()) as {
    result?: { items?: JpDlcSearchItem[] };
  };
  const items = data.result?.items ?? [];

  const out: DlcItem[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const isDlc =
      item.sctg === "aoc" || item.sform === "DLC" || item.sform === "DL_DLC";
    if (!isDlc || !item.title) continue;

    const normTitle = normalizeGameTitle(item.title);
    if (normQuery) {
      const escapedQuery = normQuery.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const matchesWhole =
        normTitle.startsWith(normQuery) ||
        new RegExp(`(?:^|\\s)${escapedQuery}(?:\\s|$)`).test(normTitle);
      if (!matchesWhole) continue;
    }
    if (seen.has(normTitle)) continue;
    seen.add(normTitle);

    const reg = item.price !== undefined ? Number(item.price) : NaN;
    const curr =
      item.current_price !== undefined ? Number(item.current_price) : NaN;
    const validReg = Number.isFinite(reg) ? reg : null;
    const validCurr = Number.isFinite(curr) ? curr : null;
    const onSale =
      item.sale_flg === "1" &&
      validCurr !== null &&
      validReg !== null &&
      validCurr < validReg;
    const effective = onSale ? validCurr : validReg;
    const disc = item.drate?.[0] ? Math.round(Number(item.drate[0]) || 0) : 0;

    out.push({
      id: item.nsuid || item.id || `jp-${normTitle}`,
      title: item.title.trim(),
      region: "JP",
      releaseDate: item.sdate?.slice(0, 10) ?? null,
      regularPriceUsd:
        validReg !== null
          ? Math.round(validReg * JPY_TO_USD_FALLBACK * 100) / 100
          : null,
      currentPriceUsd:
        effective !== null
          ? Math.round(effective * JPY_TO_USD_FALLBACK * 100) / 100
          : null,
      discountPct: disc,
      priceFormatted: formatJpy(effective),
      eshopUrl: item.nsuid
        ? `https://store-jp.nintendo.com/item/software/D${item.nsuid}`
        : null,
      excerpt: item.text?.trim() || null,
    });
  }
  return out;
}

export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const gameId = url.searchParams.get("gameId")?.trim();
  const title = url.searchParams.get("title")?.trim();
  const euUrl = url.searchParams.get("euUrl")?.trim() || null;
  const jpHint =
    url.searchParams.get("jp") === "1" || url.searchParams.get("jp") === "true";

  if (!title) {
    return Response.json({ error: "Missing title" }, { status: 400 });
  }

  const cacheKey = `dlc:v1:${gameId || normalizeGameTitle(title)}`;
  const cached = await getCachedJson<{ dlcs: DlcItem[] }>(cacheKey);
  if (cached) {
    return Response.json({ dlcs: cached.dlcs, cached: true });
  }

  try {
    let dlcs = jpHint ? [] : await fetchEuDlcs(title, euUrl);
    if (dlcs.length === 0) {
      dlcs = await fetchJpDlcs(title);
    }

    await setCachedJson(cacheKey, { dlcs }, 168);
    return Response.json({ dlcs, cached: false });
  } catch (err) {
    console.warn("[/api/dlc] Non-fatal lookup failure:", err);
    return Response.json({ dlcs: [], cached: false });
  }
}
