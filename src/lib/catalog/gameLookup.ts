import { and, desc, eq, inArray, or, sql, type SQL } from "drizzle-orm";
import { getDb, isDatabaseConfigured } from "@/db/client";
import { games } from "@/db/schema";
import { rankCandidatesWithMMR } from "../ranking/mmrRanker";
import { DEFAULT_FILTERS } from "../storage/catalogConstants";
import type { GameRecord, RankedGame, ScoreBreakdown } from "../types";
import { deduplicateGames, normalizeBaseTitleKey } from "./filters";
import {
  GAME_CATALOG_PROJECTION,
  mapRawRowsToGameRecords,
  withTransientDbRetry,
  type CatalogGameRow,
} from "./loader";
import { hydratePublishersAndOffers } from "./sqlFastPath";
import { buildNotStandaloneDlcCondition, PG_INT32_MAX } from "./sqlSearch";

export interface GameDetailPayload {
  game: GameRecord;
  scores: ScoreBreakdown;
  relatedGames: RankedGame[];
}

const BROAD_GENRES = new Set(["action", "adventure", "indie", "arcade"]);

function scoreRelatedCandidate(
  primary: GameRecord,
  cand: GameRecord
): number {
  let score = cand.effectiveQualityScore * 0.25;
  if (primary.franchiseId != null && cand.franchiseId === primary.franchiseId) {
    score += 50;
  }
  if (
    (primary.igdbId != null && cand.similarIgdbIds.includes(primary.igdbId)) ||
    (cand.igdbId != null && primary.similarIgdbIds.includes(cand.igdbId))
  ) {
    score += 40;
  }

  const pGenres = new Set(primary.genres.map((g) => g.toLowerCase()));
  for (const g of cand.genres) {
    const gl = g.toLowerCase();
    if (pGenres.has(gl)) {
      score += BROAD_GENRES.has(gl) ? 3 : 16;
    }
  }

  const pMech = new Set(primary.mechanicsTags.map((m) => m.toLowerCase()));
  for (const m of cand.mechanicsTags) {
    if (pMech.has(m.toLowerCase())) {
      score += 10;
    }
  }
  return score;
}

/**
 * Loads a single game by slug from Neon Postgres along with hydrated storefront offers,
 * publisher telemetry, computed ScoreBreakdown, and top 4 related Switch titles.
 */
export async function getGameDetailBySlug(
  rawSlug: string
): Promise<GameDetailPayload | null> {
  const cleanSlug = decodeURIComponent(rawSlug).trim().slice(0, 200);
  if (!cleanSlug || !isDatabaseConfigured()) return null;

  const db = getDb();
  const rows = await withTransientDbRetry(() =>
    db
      .select({
        ...GAME_CATALOG_PROJECTION,
        summary: games.summary,
      })
      .from(games)
      .where(and(eq(games.slug, cleanSlug), eq(games.isStale, false)))
      .limit(1)
  );

  const primaryRow = rows[0];
  if (!primaryRow) return null;

  const relatedConds: SQL[] = [];
  if (primaryRow.franchiseId != null) {
    relatedConds.push(eq(games.franchiseId, primaryRow.franchiseId));
  }
  const safeSimIds = primaryRow.similarIgdbIds
    .filter((id) => Number.isSafeInteger(id) && id > 0 && id <= PG_INT32_MAX)
    .slice(0, 20);
  if (safeSimIds.length > 0) {
    relatedConds.push(inArray(games.igdbId, safeSimIds));
  }
  const specificGenre = primaryRow.genres.find(
    (g) => !BROAD_GENRES.has(g.toLowerCase())
  );
  const queryGenre = specificGenre ?? primaryRow.genres[0];
  if (queryGenre) {
    relatedConds.push(sql`${queryGenre} = ANY(${games.genres})`);
  }

  let candidateRelatedRows: CatalogGameRow[] = [];
  if (relatedConds.length > 0) {
    candidateRelatedRows = await withTransientDbRetry(() =>
      db
        .select(GAME_CATALOG_PROJECTION)
        .from(games)
        .where(
          and(
            buildNotStandaloneDlcCondition(),
            or(...relatedConds)!,
            sql`${games.id} <> ${primaryRow.id}`
          )!
        )
        .orderBy(desc(games.effectiveQualityScore))
        .limit(60)
    );
  }

  const allRows = [primaryRow, ...candidateRelatedRows];
  const { pubRows, offerRows } = await hydratePublishersAndOffers(allRows);
  const allRecords = mapRawRowsToGameRecords(allRows, pubRows, offerRows);

  const primaryGame = allRecords.find((g) => g.id === primaryRow.id);
  if (!primaryGame) return null;

  const primaryBaseKey = normalizeBaseTitleKey(primaryGame.title);
  const dedupedRelated = deduplicateGames(
    allRecords.filter(
      (g) =>
        g.id !== primaryGame.id &&
        g.canonicalGameId !== primaryGame.canonicalGameId &&
        (!primaryBaseKey || normalizeBaseTitleKey(g.title) !== primaryBaseKey) &&
        g.craftLegitimacyScore >= 35
    )
  )
    .sort((a, b) => scoreRelatedCandidate(primaryGame, b) - scoreRelatedCandidate(primaryGame, a))
    .slice(0, 12);

  const { ranked } = rankCandidatesWithMMR({
    catalogForIdf: [primaryGame, ...dedupedRelated],
    candidates: [primaryGame, ...dedupedRelated],
    library: [],
    libraryGamesMap: new Map(),
    filters: DEFAULT_FILTERS,
    preserveInputOrder: true,
    skipMmrReorder: true,
  });

  const primaryScores = ranked[0]?.scores ?? {
    composite: Number(primaryGame.effectiveQualityScore.toFixed(2)),
    quality: Number(primaryGame.effectiveQualityScore.toFixed(1)),
    tasteMatch: 0,
    graphMatch: 0,
    hiddenGem: Number((((primaryGame.hiddenGemScore + 1.5) / 4) * 100).toFixed(1)),
    dealValue: 0,
    craftLegitimacy: primaryGame.craftLegitimacyScore,
    matchedPulledBy: [],
    matchedTags: [],
  };

  return {
    game: primaryGame,
    scores: primaryScores,
    relatedGames: ranked.slice(1),
  };
}
