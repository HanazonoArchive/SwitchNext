export interface IgdbGameRaw {
  id: number;
  name: string;
  slug: string;
  alternative_names?: Array<{ name: string }>;
  aggregated_rating?: number;
  aggregated_rating_count?: number;
  rating?: number;
  rating_count?: number;
  genres?: Array<{ name: string }>;
  themes?: Array<{ name: string }>;
  keywords?: Array<{ name: string }>;
  game_modes?: Array<{ name: string }>;
  player_perspectives?: Array<{ name: string }>;
  similar_games?: number[];
  franchises?: Array<{ id: number; name: string }>;
  first_release_date?: number;
  release_dates?: Array<{ platform?: number; y?: number }>;
  cover?: { image_id: string };
  summary?: string;
  updated_at?: number;
}

export interface IgdbTimeToBeat {
  game_id: number;
  hastily?: number;
  normally?: number;
  completely?: number;
}

const SLEEP = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function fetchIgdbCatalog(options: {
  limit?: number;
  updatedSinceEpoch?: number;
}): Promise<{
  games: IgdbGameRaw[];
  timeToBeats: Map<number, IgdbTimeToBeat>;
  maxUpdatedAt: number | null;
}> {
  const clientId = process.env.IGDB_CLIENT_ID;
  const clientSecret = process.env.IGDB_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    console.log("[IGDB] Skipped: IGDB_CLIENT_ID / IGDB_CLIENT_SECRET not configured.");
    return { games: [], timeToBeats: new Map(), maxUpdatedAt: null };
  }

  const tokenRes = await fetch(
    `https://id.twitch.tv/oauth2/token?client_id=${encodeURIComponent(clientId)}&client_secret=${encodeURIComponent(clientSecret)}&grant_type=client_credentials`,
    { method: "POST", signal: AbortSignal.timeout(12000) }
  );
  if (!tokenRes.ok) {
    throw new Error(`Twitch OAuth failed (${tokenRes.status}): ${await tokenRes.text()}`);
  }
  const { access_token } = (await tokenRes.json()) as { access_token: string };

  const headers = {
    "Client-ID": clientId,
    Authorization: `Bearer ${access_token}`,
    "Content-Type": "text/plain",
  };

  const maxTotal = options.limit ?? 2000;
  const games: IgdbGameRaw[] = [];
  let offset = 0;
  let maxUpdatedAt: number | null = null;

  while (games.length < maxTotal) {
    const batchSize = Math.min(500, maxTotal - games.length);
    const whereClause = options.updatedSinceEpoch
      ? `platforms = (130) & updated_at > ${options.updatedSinceEpoch}`
      : `platforms = (130)`;
    const body = `fields name,slug,alternative_names.name,aggregated_rating,aggregated_rating_count,rating,rating_count,genres.name,themes.name,keywords.name,game_modes.name,player_perspectives.name,similar_games,franchises.id,franchises.name,first_release_date,release_dates.platform,release_dates.y,cover.image_id,summary,updated_at; where ${whereClause}; sort aggregated_rating_count desc; limit ${batchSize}; offset ${offset};`;

    const res = await fetch("https://api.igdb.com/v4/games", {
      method: "POST",
      headers,
      body,
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      throw new Error(`IGDB /games failed (${res.status}): ${await res.text()}`);
    }
    const batch = (await res.json()) as IgdbGameRaw[];
    if (batch.length === 0) break;

    for (const g of batch) {
      games.push(g);
      if (g.updated_at && (maxUpdatedAt === null || g.updated_at > maxUpdatedAt)) {
        maxUpdatedAt = g.updated_at;
      }
    }
    offset += batch.length;
    if (batch.length < batchSize) break;
    await SLEEP(280); // Stay safely <= 4 req/sec
  }

  // Fetch time-to-beats in chunks of 100 IGDB game IDs
  const timeToBeats = new Map<number, IgdbTimeToBeat>();
  const ids = games.map((g) => g.id);
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    try {
      const tRes = await fetch("https://api.igdb.com/v4/game_time_to_beats", {
        method: "POST",
        headers,
        body: `fields game_id,hastily,normally,completely; where game_id = (${chunk.join(",")}); limit 100;`,
        signal: AbortSignal.timeout(12000),
      });
      if (tRes.ok) {
        const rows = (await tRes.json()) as IgdbTimeToBeat[];
        for (const r of rows) {
          timeToBeats.set(r.game_id, r);
        }
      }
    } catch {
      // Non-fatal per batch
    }
    await SLEEP(280);
  }

  return { games, timeToBeats, maxUpdatedAt };
}
