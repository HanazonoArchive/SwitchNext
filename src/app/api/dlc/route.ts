import { fetchEuDlcs, fetchJpDlcs, normalizeGameTitle } from "@/lib/eshop/dlcLookup";
import { getCachedJson, setCachedJson } from "@/lib/rateLimit";
import type { DlcItem } from "@/lib/types";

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
