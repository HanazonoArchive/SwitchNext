export interface LiveNintendoPriceEntry {
  nsuid: string;
  salesStatus: string;
  regularPrice: number | null;
  salePrice: number | null;
  discountPct: number;
}

export interface FetchLivePricesOptions {
  maxItems?: number;
  concurrency?: number;
  timeoutMs?: number;
}

function parsePriceValue(raw: string | number | null | undefined): number | null {
  if (raw == null) return null;
  const n = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * Fetches live storefront prices & sales_status in batches of 50 NSUIDs from
 * Nintendo's public `api.ec.nintendo.com/v1/price` API.
 */
export async function fetchLiveNintendoPrices(
  country: "US" | "GB" | "JP",
  lang: "en" | "ja",
  nsuids: string[],
  options: FetchLivePricesOptions = {}
): Promise<Map<string, LiveNintendoPriceEntry>> {
  const result = new Map<string, LiveNintendoPriceEntry>();
  const uniqueIds = Array.from(
    new Set(
      nsuids
        .map((id) => id.trim())
        .filter((id) => /^\d{10,20}$/.test(id))
    )
  );
  const cappedIds =
    typeof options.maxItems === "number" && options.maxItems > 0
      ? uniqueIds.slice(0, options.maxItems)
      : uniqueIds;
  if (cappedIds.length === 0) return result;

  const batches: string[][] = [];
  for (let i = 0; i < cappedIds.length; i += 50) {
    batches.push(cappedIds.slice(i, i + 50));
  }

  const concurrency = Math.max(1, Math.min(12, options.concurrency ?? 6));
  const timeoutMs = options.timeoutMs ?? 8000;
  let nextIdx = 0;

  async function worker(): Promise<void> {
    while (true) {
      const idx = nextIdx++;
      if (idx >= batches.length) return;
      const batch = batches[idx];
      const url = `https://api.ec.nintendo.com/v1/price?country=${country}&lang=${lang}&ids=${batch.join(",")}`;
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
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
          const regularPrice = parsePriceValue(row.regular_price?.raw_value);
          const rawSale = parsePriceValue(row.discount_price?.raw_value);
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
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, batches.length) }, () => worker())
  );

  return result;
}
