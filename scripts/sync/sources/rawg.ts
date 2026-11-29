export interface RawgGameItem {
  id: number;
  slug: string;
  name: string;
  released: string | null;
  metacritic: number | null;
  rating: number;
  ratings_count: number;
  playtime: number;
  added: number;
  genres: Array<{ name: string }>;
  tags: Array<{ name: string }>;
}

/**
 * Optional RAWG API v1 enricher (Nintendo Switch platform ID = 7).
 * Only runs when RAWG_API_KEY is configured in .env.
 */
export async function fetchRawgSwitchCatalog(
  maxPages = 10
): Promise<Map<string, RawgGameItem>> {
  const apiKey = process.env.RAWG_API_KEY;
  const byName = new Map<string, RawgGameItem>();
  if (!apiKey || !apiKey.trim()) {
    return byName;
  }

  for (let page = 1; page <= maxPages; page++) {
    try {
      const url = `https://api.rawg.io/api/games?key=${encodeURIComponent(
        apiKey
      )}&platforms=7&ordering=-added&page_size=40&page=${page}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
      if (!res.ok) break;
      const json = (await res.json()) as {
        results?: RawgGameItem[];
        next?: string | null;
      };
      for (const item of json.results ?? []) {
        byName.set(item.name.toLowerCase().trim(), item);
      }
      if (!json.next) break;
    } catch {
      break;
    }
  }

  return byName;
}
