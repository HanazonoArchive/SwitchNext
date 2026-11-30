import {
  and,
  asc,
  desc,
  gte,
  inArray,
  notInArray,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { getDb } from "@/db/client";
import { gameEshopOffers, games, publishers } from "@/db/schema";
import { normalizeBaseTitleKey } from "./filters";
import {
  GAME_CATALOG_PROJECTION,
  mapRawRowsToGameRecords,
  OFFER_CATALOG_PROJECTION,
  withTransientDbRetry,
  type CatalogGameRow,
  type CatalogOfferRow,
  type CatalogPublisherRow,
} from "./loader";
import {
  buildDiscoverSqlOrderBy,
  buildDiscoverSqlWhere,
  buildSqlTasteBoostExpression,
} from "./sqlFiltersAndTaste";
import {
  buildNotStandaloneDlcCondition,
  buildSqlSearchCondition,
  lookupVirtualReferenceRows,
} from "./sqlSearch";
import { normalizeText } from "../ranking/text";
import { isEnglishTag } from "../tags";
import type { DiscoverFilters, GameRecord, LibraryEntry, SortOrder } from "../types";

export { buildSqlSearchCondition, escapeLikePattern } from "./sqlSearch";

const GENRES_CACHE_TTL_MS = 15 * 60_000;
let cachedGenresList: { values: string[]; loadedAt: number } | null = null;

function extractExecuteRows<T>(res: unknown): T[] {
  if (Array.isArray(res)) return res as T[];
  return ((res as { rows?: T[] } | null)?.rows ?? []) as T[];
}

async function loadAvailableGenresFromSql(): Promise<string[]> {
  if (
    cachedGenresList &&
    Date.now() - cachedGenresList.loadedAt < GENRES_CACHE_TTL_MS
  ) {
    return cachedGenresList.values;
  }

  const db = getDb();
  const rows = await withTransientDbRetry(() =>
    db.execute(
      sql`SELECT DISTINCT unnest(genres) AS genre FROM ${games} WHERE ${games.isStale} = false`
    )
  );

  const genreSet = new Set<string>();
  const rawRows = extractExecuteRows<{ genre?: unknown }>(rows);
  for (const row of rawRows) {
    if (typeof row.genre !== "string") continue;
    const clean = row.genre.trim();
    if (
      !clean ||
      !isEnglishTag(clean) ||
      clean === "Updates" ||
      clean === "Shop Shop" ||
      clean === "Application"
    ) {
      continue;
    }
    genreSet.add(clean === "Role-Playing" ? "RPG" : clean);
  }

  const values = Array.from(genreSet).sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: "base" })
  );
  cachedGenresList = { values, loadedAt: Date.now() };
  return values;
}

export async function hydratePublishersAndOffers(
  rows: CatalogGameRow[]
): Promise<{ pubRows: CatalogPublisherRow[]; offerRows: CatalogOfferRow[] }> {
  if (rows.length === 0) return { pubRows: [], offerRows: [] };
  const db = getDb();
  const gameIds = Array.from(new Set(rows.map((r) => r.id)));
  const publisherIds = Array.from(
    new Set(
      rows
        .map((r) => r.publisherId)
        .filter((id): id is number => typeof id === "number" && id > 0)
    )
  );

  const [pubRows, offerRows] = await Promise.all([
    publisherIds.length > 0
      ? withTransientDbRetry(() =>
          db
            .select({
              id: publishers.id,
              legitimacyEb: publishers.legitimacyEb,
              isSlopMill: publishers.isSlopMill,
            })
            .from(publishers)
            .where(inArray(publishers.id, publisherIds))
        )
      : Promise.resolve([]),
    withTransientDbRetry(() =>
      db
        .select(OFFER_CATALOG_PROJECTION)
        .from(gameEshopOffers)
        .where(inArray(gameEshopOffers.gameId, gameIds))
    ),
  ]);

  return { pubRows, offerRows };
}

/**
 * Cold-start SQL search for GET /api/games: queries bounded candidate rows directly
 * from Neon Postgres instead of transferring the full 10k-row catalog over WAN.
 */
export async function searchColdGamesFromSql(params: {
  q?: string;
  hideSlop?: boolean;
  limit?: number;
  offset?: number;
  sort?: "az" | "quality";
}): Promise<{
  candidates: GameRecord[];
  totalEligibleSql: number;
  sqlOffset: number;
  dataSourceMode: "postgres";
}> {
  const rawQ = (params.q ?? "").trim();
  const hideSlop = params.hideSlop ?? true;
  const limit = Math.max(1, Math.min(200, params.limit ?? 30));
  const offset = Math.max(0, params.offset ?? 0);
  const sort = params.sort ?? "quality";

  const conditions: SQL[] = [buildNotStandaloneDlcCondition()];
  if (hideSlop) {
    conditions.push(gte(games.craftLegitimacyScore, 35));
  }
  if (rawQ) {
    const searchCond = buildSqlSearchCondition(rawQ);
    if (searchCond) conditions.push(searchCond);
  }
  const whereClause = and(...conditions)!;

  const orderBy =
    sort === "az"
      ? [asc(games.title), asc(games.id)]
      : [desc(games.effectiveQualityScore), asc(games.id)];

  const useSqlOffset = !rawQ || offset >= 250;
  const sqlOffset = useSqlOffset ? offset : 0;
  const candidateLimit = rawQ
    ? useSqlOffset
      ? Math.min(240, limit + 40)
      : Math.min(350, Math.max(offset + limit + 60, 160))
    : limit;

  const { rows, exactTotal } = await queryDeduplicatedPage(
    whereClause,
    orderBy,
    candidateLimit,
    sqlOffset
  );

  const { pubRows, offerRows } = await hydratePublishersAndOffers(rows);
  const records = mapRawRowsToGameRecords(rows, pubRows, offerRows);

  return {
    candidates: records,
    totalEligibleSql: exactTotal,
    sqlOffset,
    dataSourceMode: "postgres",
  };
}

const DEDUP_SELECT_PROJECTION_SQL = sql`
  ${games.id} AS "id",
  ${games.canonicalGameId} AS "canonicalGameId",
  ${games.editionType} AS "editionType",
  ${games.slug} AS "slug",
  ${games.title} AS "title",
  ${games.normalizedTitle} AS "normalizedTitle",
  ${games.alternativeNames} AS "alternativeNames",
  ${games.igdbId} AS "igdbId",
  ${games.wikidataQid} AS "wikidataQid",
  ${games.wikipediaTitle} AS "wikipediaTitle",
  ${games.wikipediaUrl} AS "wikipediaUrl",
  ${games.igdbUrl} AS "igdbUrl",
  ${games.coverUrl} AS "coverUrl",
  left(${games.summary}, 280) AS "summary",
  ${games.targetConsole} AS "targetConsole",
  ${games.hasSwitch2Upgrade} AS "hasSwitch2Upgrade",
  ${games.ns2CompatibilityCode} AS "ns2CompatibilityCode",
  ${games.firstReleaseYear} AS "firstReleaseYear",
  ${games.switchReleaseYear} AS "switchReleaseYear",
  ${games.regionsAvailable} AS "regionsAvailable",
  ${games.isDelisted} AS "isDelisted",
  ${games.hasPhysical} AS "hasPhysical",
  ${games.physicalOnly} AS "physicalOnly",
  ${games.supportedLanguages} AS "supportedLanguages",
  ${games.supportsEnglish} AS "supportsEnglish",
  ${games.hasDemo} AS "hasDemo",
  ${games.isCloudVersion} AS "isCloudVersion",
  ${games.includedInNso} AS "includedInNso",
  ${games.lowestPriceUsdEquiv} AS "lowestPriceUsdEquiv",
  ${games.lowestSaleUsdEquiv} AS "lowestSaleUsdEquiv",
  ${games.bestDiscountPct} AS "bestDiscountPct",
  ${games.criticScore} AS "criticScore",
  ${games.criticCount} AS "criticCount",
  ${games.userScore} AS "userScore",
  ${games.userCount} AS "userCount",
  ${games.bayesianScore} AS "bayesianScore",
  ${games.effectiveQualityScore} AS "effectiveQualityScore",
  ${games.hltbMainH} AS "hltbMainH",
  ${games.hltbCompH} AS "hltbCompH",
  ${games.wikiPageviews30d} AS "wikiPageviews30d",
  ${games.eshopPopularityRank} AS "eshopPopularityRank",
  ${games.reportedSalesMillions} AS "reportedSalesMillions",
  ${games.hiddenGemScore} AS "hiddenGemScore",
  ${games.publisherId} AS "publisherId",
  ${games.publisherName} AS "publisherName",
  ${games.productionTier} AS "productionTier",
  ${games.releaseOrigin} AS "releaseOrigin",
  ${games.craftLegitimacyScore} AS "craftLegitimacyScore",
  ${games.isDiscountSpam} AS "isDiscountSpam",
  ${games.cloneRiskScore} AS "cloneRiskScore",
  ${games.cloneTargetTitle} AS "cloneTargetTitle",
  ${games.slopRisk} AS "slopRisk",
  ${games.postLaunchRedemption} AS "postLaunchRedemption",
  ${games.postLaunchNote} AS "postLaunchNote",
  ${games.genres} AS "genres",
  ${games.themes} AS "themes",
  ${games.keywords} AS "keywords",
  ${games.gameModes} AS "gameModes",
  ${games.perspectives} AS "perspectives",
  ${games.mechanicsTags} AS "mechanicsTags",
  ${games.similarIgdbIds} AS "similarIgdbIds",
  ${games.franchiseId} AS "franchiseId",
  ${games.franchiseName} AS "franchiseName",
  ${games.difficultyTier} AS "difficultyTier",
  ${games.handHoldingLevel} AS "handHoldingLevel",
  ${games.switchPerfTier} AS "switchPerfTier",
  ${games.oneLineHook} AS "oneLineHook"
`;

type DedupGameQueryRow = CatalogGameRow & { exactTotal?: number };

async function queryDeduplicatedPage(
  whereClause: SQL,
  orderBy: SQL[],
  limit: number,
  offset: number,
  excludeBaseTitleKeys?: string[]
): Promise<{ rows: CatalogGameRow[]; exactTotal: number }> {
  const db = getDb();
  const orderSql = sql.join(orderBy, sql`, `);
  const baseKeyExclusionSql =
    excludeBaseTitleKeys && excludeBaseTitleKeys.length > 0
      ? sql`WHERE base_title_key IS NULL OR ${notInArray(sql`base_title_key`, excludeBaseTitleKeys)}`
      : sql``;
  const cteBody = sql`
    WITH filtered AS (
      SELECT
        ${games}.*,
        NULLIF(trim(regexp_replace(
          regexp_replace(
            regexp_replace(
              regexp_replace(lower(${games.title}), '[™®©]', '', 'g'),
              '\\m(nintendo switch 2 edition|definitive edition|platinum edition|deluxe edition|complete edition|final cut|digital deluxe)\\M',
              '',
              'gi'
            ),
            '(デジタルデラックスエディション|ダウンロード版デジタル豪華版)',
            '',
            'g'
          ),
          '[[:punct:][:space:]]+',
          ' ',
          'g'
        )), '') AS base_title_key,
        (${games.effectiveQualityScore}
          + CASE WHEN ${games.editionType} = 'base' THEN 25 ELSE 0 END
          + CASE WHEN ${games.supportsEnglish} THEN 20 ELSE 0 END
          + CASE WHEN NOT ${games.isDelisted} THEN 15 ELSE 0 END
          + CASE WHEN 'US' = ANY(${games.regionsAvailable}) OR 'EU' = ANY(${games.regionsAvailable}) THEN 10 ELSE 0 END
        ) AS dedup_priority
      FROM ${games}
      WHERE ${whereClause}
    ),
    dedup_canon AS (
      SELECT DISTINCT ON (canonical_game_id) *
      FROM filtered
      ORDER BY canonical_game_id, dedup_priority DESC, id ASC
    ),
    dedup_all AS (
      SELECT DISTINCT ON (COALESCE(base_title_key, canonical_game_id)) *
      FROM dedup_canon
      ${baseKeyExclusionSql}
      ORDER BY COALESCE(base_title_key, canonical_game_id), dedup_priority DESC, id ASC
    )
  `;

  const rawRes = await withTransientDbRetry(() =>
    db.execute(sql`
      ${cteBody}
      SELECT ${DEDUP_SELECT_PROJECTION_SQL}, count(*) OVER()::int AS "exactTotal"
      FROM dedup_all AS games
      ORDER BY ${orderSql}
      LIMIT ${limit}
      OFFSET ${offset}
    `)
  );

  const rawRows = extractExecuteRows<DedupGameQueryRow>(rawRes);

  if (rawRows.length > 0) {
    const exactTotal = rawRows[0].exactTotal ?? rawRows.length;
    return { rows: rawRows, exactTotal };
  }

  if (offset === 0) {
    return { rows: [], exactTotal: 0 };
  }

  const countOnlyRes = await withTransientDbRetry(() =>
    db.execute(sql`
      ${cteBody}
      SELECT count(*)::int AS "exactTotal"
      FROM dedup_all
    `)
  );
  const countRows = extractExecuteRows<{ exactTotal?: number }>(countOnlyRes);
  return {
    rows: [],
    exactTotal: countRows[0]?.exactTotal ?? 0,
  };
}

/**
 * Cold-start SQL candidate loader for POST /api/discover: deduplicates editions in SQL
 * identically to TypeScript `deduplicateGames` and paginates over the exact post-dedup
 * dataset so every page index matches the displayed total and never returns empty tail pages.
 */
export async function retrieveColdCandidatesFromSql(params: {
  filters: DiscoverFilters;
  library: LibraryEntry[];
  directSearchQuery: string;
  sortBy: SortOrder;
  page: number;
  pageSize: number;
  desiredTags?: string[];
  avoidTags?: string[];
  boostKeywords?: string[];
  referenceTitle?: string | null;
  requireTasteMatch?: boolean;
  excludeGameIds?: number[];
  excludeCanonicalIds?: string[];
  needShelfPool?: boolean;
}): Promise<{
  candidates: GameRecord[];
  libraryGames: GameRecord[];
  referenceGames: GameRecord[];
  availableGenres: string[];
  totalEligibleSql: number;
  sqlSliceOffset: number;
  sqlCandidateLimit: number;
  excludedShelvesInSql: boolean;
}> {
  const db = getDb();
  const libIds = Array.from(
    new Set(params.library.map((e) => e.gameId).filter((id) => id > 0))
  );
  const libCanonicals = Array.from(
    new Set(params.library.map((e) => e.canonicalGameId).filter(Boolean))
  );
  const libNormTitles = Array.from(
    new Set(
      params.library
        .map((e) => normalizeText(e.title))
        .filter((t) => t.length >= 2)
    )
  ).slice(0, 60);

  const [libraryRows, referenceRows] = await Promise.all([
    libIds.length > 0 || libCanonicals.length > 0 || libNormTitles.length > 0
      ? withTransientDbRetry(() =>
          db
            .select(GAME_CATALOG_PROJECTION)
            .from(games)
            .where(
              or(
                libIds.length > 0 ? inArray(games.id, libIds) : undefined,
                libCanonicals.length > 0
                  ? inArray(games.canonicalGameId, libCanonicals)
                  : undefined,
                libNormTitles.length > 0
                  ? inArray(games.normalizedTitle, libNormTitles)
                  : undefined
              )
            )
            .limit(350)
        )
      : Promise.resolve([]),
    !params.directSearchQuery && params.referenceTitle
      ? lookupVirtualReferenceRows(params.referenceTitle)
      : Promise.resolve([]),
  ]);

  const excludeFranchiseIds =
    params.filters.excludeSameFranchise && libraryRows.length > 0
      ? Array.from(
          new Set(
            libraryRows
              .filter((r) => {
                const entry = params.library.find(
                  (e) => e.gameId === r.id || e.canonicalGameId === r.canonicalGameId
                );
                return entry && (entry.status === "loved" || entry.status === "owned");
              })
              .map((r) => r.franchiseId)
              .filter((id): id is number => id != null)
          )
        )
      : [];

  const whereClause = buildDiscoverSqlWhere(
    params.filters,
    params.library,
    params.directSearchQuery,
    params.excludeGameIds,
    params.excludeCanonicalIds,
    excludeFranchiseIds,
    {
      desiredTags: params.desiredTags,
      boostKeywords: params.boostKeywords,
      avoidTags: params.avoidTags,
      requireTasteMatch: params.requireTasteMatch,
      referenceRows,
    }
  );
  const tasteBoostSql = !params.directSearchQuery
    ? buildSqlTasteBoostExpression(
        libraryRows,
        params.library,
        params.filters,
        params.desiredTags,
        params.boostKeywords,
        params.avoidTags,
        referenceRows
      )
    : null;
  const orderBy = buildDiscoverSqlOrderBy(
    params.filters,
    params.sortBy,
    tasteBoostSql
  );

  const excludeBaseTitleKeys =
    !params.directSearchQuery && params.library.length > 0
      ? Array.from(
          new Set(
            params.library
              .map((e) => normalizeBaseTitleKey(e.title))
              .filter(Boolean)
          )
        )
      : [];

  const startIndex = Math.max(0, (params.page - 1) * params.pageSize);
  const directQueryNeedsRankPool =
    Boolean(params.directSearchQuery) && startIndex + params.pageSize <= 400;
  const needWidePoolForShelves = Boolean(params.needShelfPool) && params.page === 1;
  let effectiveSliceOffset =
    directQueryNeedsRankPool || needWidePoolForShelves ? 0 : startIndex;
  const candidateLimit = directQueryNeedsRankPool
    ? 400
    : needWidePoolForShelves
      ? Math.max(180, params.pageSize + 96)
      : params.pageSize;

  const [availableGenres, initialPage] = await Promise.all([
    loadAvailableGenresFromSql(),
    queryDeduplicatedPage(
      whereClause,
      orderBy,
      candidateLimit,
      effectiveSliceOffset,
      excludeBaseTitleKeys
    ),
  ]);

  let candidateRows = initialPage.rows;
  const totalEligibleSql = initialPage.exactTotal;

  if (
    effectiveSliceOffset > 0 &&
    totalEligibleSql > 0 &&
    candidateRows.length === 0
  ) {
    const lastValidPage = Math.max(1, Math.ceil(totalEligibleSql / params.pageSize));
    effectiveSliceOffset = Math.max(0, (lastValidPage - 1) * params.pageSize);
    const snapped = await queryDeduplicatedPage(
      whereClause,
      orderBy,
      candidateLimit,
      effectiveSliceOffset,
      excludeBaseTitleKeys
    );
    candidateRows = snapped.rows;
  }

  // Deduplicate combined rows before hydrating offers/publishers
  const byId = new Map<number, CatalogGameRow>();
  for (const r of [...candidateRows, ...libraryRows, ...referenceRows]) {
    if (!byId.has(r.id)) byId.set(r.id, r);
  }
  const allRows = Array.from(byId.values());
  const { pubRows, offerRows } = await hydratePublishersAndOffers(allRows);
  const allRecords = mapRawRowsToGameRecords(allRows, pubRows, offerRows);
  const recordById = new Map(allRecords.map((g) => [g.id, g]));

  const candidates = candidateRows
    .map((r) => recordById.get(r.id))
    .filter((g): g is GameRecord => Boolean(g));
  const libraryGames = libraryRows
    .map((r) => recordById.get(r.id))
    .filter((g): g is GameRecord => Boolean(g));
  const referenceGames = referenceRows
    .map((r) => recordById.get(r.id))
    .filter((g): g is GameRecord => Boolean(g));

  return {
    candidates,
    libraryGames,
    referenceGames,
    availableGenres,
    totalEligibleSql,
    sqlSliceOffset: effectiveSliceOffset,
    sqlCandidateLimit: candidateLimit,
    excludedShelvesInSql: Boolean(
      (params.excludeGameIds && params.excludeGameIds.length > 0) ||
        (params.excludeCanonicalIds && params.excludeCanonicalIds.length > 0)
    ),
  };
}
