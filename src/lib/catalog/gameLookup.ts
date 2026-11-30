import { and, desc, eq, inArray, or, sql, type SQL } from "drizzle-orm";
import { getDb, isDatabaseConfigured } from "@/db/client";
import { games } from "@/db/schema";
import { rankCandidatesWithMMR } from "../ranking/mmrRanker";
import {
  buildIdfMap,
  cosineSimilarityMaps,
  toTfIdfVector,
} from "../ranking/text";
import { DEFAULT_FILTERS } from "../storage/catalogConstants";
import type {
  GameRecord,
  LibraryEntry,
  RankedGame,
  ScoreBreakdown,
} from "../types";
import { deduplicateGames, normalizeBaseTitleKey } from "./filters";
import {
  GAME_CATALOG_PROJECTION,
  isCatalogMemoryCacheWarm,
  loadCatalogWithArtifacts,
  mapRawRowsToGameRecords,
  withTransientDbRetry,
  type CatalogGameRow,
} from "./loader";
import { hydratePublishersAndOffers } from "./sqlFastPath";
import { buildNotStandaloneDlcCondition, PG_INT32_MAX } from "./sqlSearch";

export interface PersonalizedGameFitResult {
  scores: ScoreBreakdown;
  dislikedMatchTitles: string[];
  positiveCount: number;
  skippedCount: number;
}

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

/**
 * Scores a single game deterministically against a user's browser library
 * (`loved` / `owned` / `disliked`), returning calibrated taste match scores
 * and any matching skipped titles for library-aware verdict rendering.
 */
export async function computePersonalizedGameFit(params: {
  gameId: number;
  library: LibraryEntry[];
}): Promise<PersonalizedGameFitResult | null> {
  const { gameId, library } = params;
  if (!Number.isSafeInteger(gameId) || gameId <= 0 || gameId > PG_INT32_MAX) {
    return null;
  }
  if (!isDatabaseConfigured()) return null;

  const libraryIds = Array.from(
    new Set(
      library
        .map((e) => e.gameId)
        .filter(
          (id) => Number.isSafeInteger(id) && id > 0 && id <= PG_INT32_MAX
        )
    )
  );

  let primaryGame: GameRecord | undefined;
  let catalogForIdf: GameRecord[] = [];
  const libraryGamesMap = new Map<number, GameRecord>();

  if (process.env.NODE_ENV !== "test" && isCatalogMemoryCacheWarm()) {
    const { catalog } = await loadCatalogWithArtifacts();
    const byId = new Map(catalog.map((g) => [g.id, g]));
    primaryGame = byId.get(gameId);
    if (!primaryGame) return null;
    for (const id of libraryIds) {
      const g = byId.get(id);
      if (g) libraryGamesMap.set(id, g);
    }
    catalogForIdf = catalog;
  } else {
    const db = getDb();
    const lookupIds = Array.from(new Set([gameId, ...libraryIds]));
    const [targetAndLibRows, backdropRows] = await Promise.all([
      withTransientDbRetry(() =>
        db
          .select({
            ...GAME_CATALOG_PROJECTION,
            summary: games.summary,
          })
          .from(games)
          .where(and(inArray(games.id, lookupIds), eq(games.isStale, false)))
      ),
      withTransientDbRetry(() =>
        db
          .select(GAME_CATALOG_PROJECTION)
          .from(games)
          .where(and(buildNotStandaloneDlcCondition(), eq(games.isStale, false)))
          .orderBy(desc(games.effectiveQualityScore))
          .limit(60)
      ),
    ]);

    const byRowId = new Map<number, CatalogGameRow>();
    for (const row of [...targetAndLibRows, ...backdropRows]) {
      if (!byRowId.has(row.id)) byRowId.set(row.id, row);
    }
    const mergedRows = Array.from(byRowId.values());
    const { pubRows, offerRows } = await hydratePublishersAndOffers(mergedRows);
    const records = mapRawRowsToGameRecords(mergedRows, pubRows, offerRows);
    const recordMap = new Map(records.map((g) => [g.id, g]));

    primaryGame = recordMap.get(gameId);
    if (!primaryGame) return null;

    for (const id of libraryIds) {
      const g = recordMap.get(id);
      if (g) libraryGamesMap.set(id, g);
    }
    catalogForIdf = records;
  }

  const otherLibrary = library.filter((e) => e.gameId !== gameId);

  const { ranked } = rankCandidatesWithMMR({
    catalogForIdf,
    candidates: [primaryGame],
    library: otherLibrary,
    libraryGamesMap,
    filters: DEFAULT_FILTERS,
    preserveInputOrder: true,
    skipMmrReorder: true,
  });

  const scores = ranked[0]?.scores;
  if (!scores) return null;

  const dislikedEntries = otherLibrary.filter((e) => e.status === "disliked");
  const dislikedMatchTitles: string[] = [];
  if (dislikedEntries.length > 0) {
    const idf = buildIdfMap(catalogForIdf);
    const primaryVec = toTfIdfVector(primaryGame, idf);
    const matches: Array<{ title: string; sim: number }> = [];

    for (const entry of dislikedEntries) {
      const dislikedGame = libraryGamesMap.get(entry.gameId);
      if (!dislikedGame) continue;
      const graphSimilar =
        (primaryGame.igdbId != null &&
          dislikedGame.similarIgdbIds.includes(primaryGame.igdbId)) ||
        (dislikedGame.igdbId != null &&
          primaryGame.similarIgdbIds.includes(dislikedGame.igdbId));
      const cosSim = cosineSimilarityMaps(
        toTfIdfVector(dislikedGame, idf),
        primaryVec
      ).score;
      const strength = graphSimilar ? Math.max(cosSim, 0.75) : cosSim;
      if (graphSimilar || cosSim >= 0.25) {
        matches.push({ title: dislikedGame.title, sim: strength });
      }
    }

    matches.sort((a, b) => b.sim - a.sim);
    for (const m of matches.slice(0, 2)) {
      dislikedMatchTitles.push(m.title);
    }
  }

  return {
    scores,
    dislikedMatchTitles,
    positiveCount: otherLibrary.filter(
      (e) => e.status === "loved" || e.status === "owned"
    ).length,
    skippedCount: dislikedEntries.length,
  };
}
