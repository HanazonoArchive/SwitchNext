import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  lt,
  ne,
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
import { normalizeText } from "../ranking/text";
import { ACRONYM_ALIASES, SEARCH_NOISE_WORDS } from "../searchMatch";
import { isEnglishTag } from "../tags";
import type { DiscoverFilters, GameRecord, LibraryEntry, SortOrder } from "../types";

const GENRES_CACHE_TTL_MS = 15 * 60_000;
const PG_INT32_MAX = 2_147_483_647;

let cachedGenresList: { values: string[]; loadedAt: number } | null = null;

/**
 * Escapes LIKE/ILIKE metacharacters so user search input cannot trigger
 * exponential wildcard backtracking in PostgreSQL pattern matching.
 */
export function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, "\\$&");
}

function buildNotStandaloneDlcCondition(): SQL {
  return and(
    ne(games.editionType, "dlc"),
    sql`${games.title} !~* '(シーズンパス|追加パック|追加コンテンツ|エキスパンション|expansion pass|season pass|upgrade pack)'`
  )!;
}

/**
 * Builds a bounded, strictly parameterized SQL search predicate matching direct IDs,
 * eShop NSUID/product codes, acronym expansions, concatenated titles, and keywords.
 */
export function buildSqlSearchCondition(rawQuery: string): SQL | undefined {
  const trimmed = rawQuery.trim();
  if (!trimmed) return undefined;

  const lowerTrimmed = trimmed.toLowerCase();
  const compactQ = lowerTrimmed.replace(/[^a-z0-9]/g, "");
  const normQ = normalizeText(trimmed);
  const branches: SQL[] = [];

  if (compactQ.length >= 1) {
    const escapedExact = escapeLikePattern(lowerTrimmed);
    const escapedCompact = escapeLikePattern(compactQ);

    if (/^\d+$/.test(compactQ)) {
      const numericId = Number(compactQ);
      if (Number.isSafeInteger(numericId) && numericId > 0 && numericId <= PG_INT32_MAX) {
        branches.push(eq(games.id, numericId));
        branches.push(eq(games.igdbId, numericId));
      }
    }

    if (compactQ.length >= 5) {
      const likeCompact = `%${escapedCompact}%`;
      branches.push(sql`lower(${games.canonicalGameId}) LIKE ${likeCompact} ESCAPE '\\'`);
      branches.push(sql`lower(${games.slug}) LIKE ${likeCompact} ESCAPE '\\'`);
      branches.push(
        sql`EXISTS (
          SELECT 1 FROM ${gameEshopOffers} o
          WHERE o.game_id = ${games.id}
            AND (
              lower(coalesce(o.nsuid, '')) LIKE ${likeCompact} ESCAPE '\\'
              OR lower(coalesce(o.product_code, '')) LIKE ${likeCompact} ESCAPE '\\'
              OR lower(coalesce(o.eshop_url, '')) LIKE ${likeCompact} ESCAPE '\\'
            )
        )`
      );
    } else {
      branches.push(sql`lower(${games.canonicalGameId}) = ${lowerTrimmed}`);
      branches.push(sql`lower(${games.slug}) = ${lowerTrimmed}`);
      branches.push(
        sql`EXISTS (
          SELECT 1 FROM ${gameEshopOffers} o
          WHERE o.game_id = ${games.id}
            AND (
              lower(coalesce(o.nsuid, '')) = ${lowerTrimmed}
              OR lower(coalesce(o.product_code, '')) = ${lowerTrimmed}
              OR lower(coalesce(o.nsuid, '')) = ${compactQ}
              OR lower(coalesce(o.product_code, '')) = ${compactQ}
            )
        )`
      );
    }

    const aliasExpansions = ACRONYM_ALIASES[compactQ];
    if (aliasExpansions) {
      for (const alias of aliasExpansions) {
        const pattern = `%${escapeLikePattern(alias)}%`;
        branches.push(sql`lower(${games.normalizedTitle}) LIKE ${pattern} ESCAPE '\\'`);
        branches.push(
          sql`lower(array_to_string(${games.alternativeNames}, ' ')) LIKE ${pattern} ESCAPE '\\'`
        );
      }
    }

    if (compactQ.length >= 4) {
      const compactPattern = `%${escapedCompact}%`;
      branches.push(
        sql`replace(lower(${games.normalizedTitle}), ' ', '') LIKE ${compactPattern} ESCAPE '\\'`
      );
    }
    void escapedExact;
  }

  if (normQ) {
    const phrasePattern = `%${escapeLikePattern(normQ)}%`;
    branches.push(sql`lower(${games.normalizedTitle}) LIKE ${phrasePattern} ESCAPE '\\'`);
    branches.push(sql`lower(${games.title}) LIKE ${phrasePattern} ESCAPE '\\'`);
    branches.push(
      sql`lower(array_to_string(${games.alternativeNames}, ' ')) LIKE ${phrasePattern} ESCAPE '\\'`
    );

    const rawTokens = normQ.split(" ").filter(Boolean);
    const meaningful = rawTokens.filter(
      (t) => !SEARCH_NOISE_WORDS.has(t) && (t.length >= 2 || /^\d+$/.test(t))
    );
    const tokens = (meaningful.length > 0 ? meaningful : rawTokens).slice(0, 8);

    if (tokens.length > 0) {
      const perTokenClauses = tokens.map((tok) => {
        const tokLike = `%${escapeLikePattern(tok)}%`;
        const aliasHits = (ACRONYM_ALIASES[tok] ?? []).map((exp) => {
          const expLike = `%${escapeLikePattern(exp)}%`;
          return sql`lower(${games.normalizedTitle}) LIKE ${expLike} ESCAPE '\\'`;
        });
        return or(
          ...aliasHits,
          sql`lower(${games.title}) LIKE ${tokLike} ESCAPE '\\'`,
          sql`lower(${games.normalizedTitle}) LIKE ${tokLike} ESCAPE '\\'`,
          sql`lower(coalesce(${games.publisherName}, '')) LIKE ${tokLike} ESCAPE '\\'`,
          sql`lower(coalesce(${games.franchiseName}, '')) LIKE ${tokLike} ESCAPE '\\'`,
          sql`lower(coalesce(${games.oneLineHook}, '')) LIKE ${tokLike} ESCAPE '\\'`,
          sql`lower(coalesce(left(${games.summary}, 280), '')) LIKE ${tokLike} ESCAPE '\\'`,
          sql`lower(array_to_string(${games.alternativeNames}, ' ')) LIKE ${tokLike} ESCAPE '\\'`,
          sql`lower(array_to_string(${games.genres}, ' ')) LIKE ${tokLike} ESCAPE '\\'`,
          sql`lower(array_to_string(${games.themes}, ' ')) LIKE ${tokLike} ESCAPE '\\'`,
          sql`lower(array_to_string(${games.keywords}, ' ')) LIKE ${tokLike} ESCAPE '\\'`,
          sql`lower(array_to_string(${games.mechanicsTags}, ' ')) LIKE ${tokLike} ESCAPE '\\'`,
          sql`lower(array_to_string(${games.gameModes}, ' ')) LIKE ${tokLike} ESCAPE '\\'`,
          sql`lower(array_to_string(${games.perspectives}, ' ')) LIKE ${tokLike} ESCAPE '\\'`
        )!;
      });
      branches.push(and(...perTokenClauses)!);
    }
  }

  return branches.length > 0 ? or(...branches) : undefined;
}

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
    db.execute(sql`SELECT DISTINCT unnest(genres) AS genre FROM ${games}`)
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

async function hydratePublishersAndOffers(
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

const GENERIC_BROAD_TAGS = new Set(["action", "adventure", "indie"]);

function expandSqlTagSynonyms(tags: string[]): string[] {
  const out = new Set<string>();
  for (const raw of tags) {
    const t = raw.trim().toLowerCase();
    if (!t) continue;
    out.add(t);
    if (t === "rpg" || t === "role-playing" || t === "role playing") {
      out.add("rpg");
      out.add("role-playing");
      out.add("role playing");
    } else if (t === "action rpg" || t === "jrpg") {
      out.add("action rpg");
      out.add("rpg");
      out.add("role-playing");
    } else if (t === "co-op") {
      out.add("co-op");
      out.add("multiplayer");
      out.add("co-operative");
    } else if (t === "shooter" || t === "fps") {
      out.add("shooter");
      out.add("first-person shooter");
    } else if (t === "visual novel" || t === "story rich") {
      out.add("visual novel");
      out.add("story rich");
      out.add("narrative");
    }
  }
  return Array.from(out);
}

async function lookupVirtualReferenceRows(
  referenceTitle: string | null | undefined
): Promise<CatalogGameRow[]> {
  const trimmed = (referenceTitle ?? "").trim();
  if (trimmed.length < 2) return [];
  const normRef = normalizeText(trimmed);
  const compact = normRef.replace(/[^a-z0-9]/g, "");
  if (!normRef && !compact) return [];

  const aliasTitles = ACRONYM_ALIASES[compact] ?? [];
  const searchTerms = Array.from(new Set([normRef, ...aliasTitles].filter(Boolean)));
  const titleConds = searchTerms.map((term) => {
    const pat = `%${escapeLikePattern(term)}%`;
    return or(
      sql`lower(${games.normalizedTitle}) LIKE ${pat} ESCAPE '\\'`,
      sql`lower(${games.title}) LIKE ${pat} ESCAPE '\\'`
    )!;
  });

  const db = getDb();
  return withTransientDbRetry(() =>
    db
      .select(GAME_CATALOG_PROJECTION)
      .from(games)
      .where(and(buildNotStandaloneDlcCondition(), or(...titleConds))!)
      .orderBy(desc(games.effectiveQualityScore), asc(games.id))
      .limit(2)
  );
}

interface AdvisorySqlRelevance {
  desiredTags?: string[];
  boostKeywords?: string[];
  avoidTags?: string[];
  requireTasteMatch?: boolean;
  referenceRows?: CatalogGameRow[];
}

function buildDiscoverSqlWhere(
  filters: DiscoverFilters,
  library: LibraryEntry[],
  directSearchQuery: string,
  excludeGameIds?: number[],
  excludeCanonicalIds?: string[],
  excludeFranchiseIds?: number[],
  advisoryRelevance?: AdvisorySqlRelevance
): SQL {
  const conditions: SQL[] = [buildNotStandaloneDlcCondition()];

  if (excludeGameIds && excludeGameIds.length > 0) {
    conditions.push(notInArray(games.id, excludeGameIds));
  }
  if (excludeCanonicalIds && excludeCanonicalIds.length > 0) {
    conditions.push(notInArray(games.canonicalGameId, excludeCanonicalIds));
  }
  if (excludeFranchiseIds && excludeFranchiseIds.length > 0) {
    conditions.push(
      sql`(${games.franchiseId} IS NULL OR ${notInArray(games.franchiseId, excludeFranchiseIds)})`
    );
  }

  if (!directSearchQuery && library.length > 0) {
    const libIds = library.map((e) => e.gameId).filter((id) => id > 0);
    const libCanonicals = library
      .map((e) => e.canonicalGameId)
      .filter((c) => c.length > 0);
    if (libIds.length > 0) conditions.push(notInArray(games.id, libIds));
    if (libCanonicals.length > 0) {
      conditions.push(notInArray(games.canonicalGameId, libCanonicals));
    }
  }

  if (directSearchQuery) {
    const searchCond = buildSqlSearchCondition(directSearchQuery);
    if (searchCond) conditions.push(searchCond);
  }

  if (filters.consoleTarget === "switch1" && filters.mode !== "switch2_picks") {
    conditions.push(ne(games.targetConsole, "switch2"));
  }

  if (filters.hideSlop) {
    conditions.push(gte(games.craftLegitimacyScore, 35));
    conditions.push(eq(games.isDiscountSpam, false));
    conditions.push(lt(games.cloneRiskScore, 0.72));
  }

  if (filters.originFilter === "modern_and_remasters") {
    conditions.push(ne(games.releaseOrigin, "retro_reissue"));
  } else if (filters.originFilter === "originals_only") {
    conditions.push(eq(games.releaseOrigin, "modern_original"));
  } else if (filters.originFilter === "remasters_only") {
    conditions.push(eq(games.releaseOrigin, "modern_port_or_remaster"));
  } else if (filters.originFilter === "retro_only") {
    conditions.push(eq(games.releaseOrigin, "retro_reissue"));
  }

  if (filters.scaleFilter === "aaa_only") {
    conditions.push(eq(games.productionTier, "aaa"));
  } else if (filters.scaleFilter === "aa_only") {
    conditions.push(eq(games.productionTier, "aa"));
  } else if (filters.scaleFilter === "aaa_aa") {
    conditions.push(inArray(games.productionTier, ["aaa", "aa"]));
  } else if (filters.scaleFilter === "indie_gems") {
    conditions.push(eq(games.productionTier, "indie_craft"));
  }

  if (filters.regionFilter === "JP_EXCLUSIVE") {
    conditions.push(
      sql`'JP' = ANY(${games.regionsAvailable}) AND NOT ('US' = ANY(${games.regionsAvailable}) OR 'EU' = ANY(${games.regionsAvailable}))`
    );
  } else if (filters.regionFilter === "US_EU") {
    conditions.push(
      sql`('US' = ANY(${games.regionsAvailable}) OR 'EU' = ANY(${games.regionsAvailable}))`
    );
  } else if (filters.regionFilter !== "ALL") {
    conditions.push(sql`${filters.regionFilter} = ANY(${games.regionsAvailable})`);
  }

  if (filters.requireEnglish) conditions.push(eq(games.supportsEnglish, true));

  if (filters.formatFilter === "physical") {
    conditions.push(eq(games.hasPhysical, true));
  } else if (filters.formatFilter === "physical_only") {
    conditions.push(eq(games.physicalOnly, true));
  } else if (filters.formatFilter === "digital") {
    conditions.push(eq(games.physicalOnly, false));
    conditions.push(eq(games.isDelisted, false));
  } else if (filters.formatFilter === "nso") {
    conditions.push(eq(games.includedInNso, true));
  } else if (filters.formatFilter === "delisted") {
    conditions.push(eq(games.isDelisted, true));
  }

  if (filters.requireDemo) conditions.push(eq(games.hasDemo, true));
  if (filters.hideCloud) conditions.push(eq(games.isCloudVersion, false));
  if (filters.onSaleOnly) {
    conditions.push(gt(games.bestDiscountPct, 0));
    conditions.push(eq(games.isDiscountSpam, false));
  }

  if (filters.maxPriceUsd != null) {
    conditions.push(
      sql`((${games.lowestSaleUsdEquiv} IS NULL AND ${games.lowestPriceUsdEquiv} IS NULL) OR COALESCE(${games.lowestSaleUsdEquiv}, ${games.lowestPriceUsdEquiv}) <= ${filters.maxPriceUsd})`
    );
  }
  if (filters.maxHours != null) {
    conditions.push(
      sql`(${games.hltbMainH} IS NULL OR ${games.hltbMainH} <= ${filters.maxHours})`
    );
  }
  if (filters.minScore != null) {
    conditions.push(gte(games.effectiveQualityScore, filters.minScore));
  }

  const selectedGenres = (
    filters.genres && filters.genres.length > 0
      ? filters.genres
      : filters.genre
        ? [filters.genre]
        : []
  ).map((gn) => gn.toLowerCase());

  if (selectedGenres.length > 0) {
    const genreBranches = selectedGenres.map((targetGenre) => {
      if (targetGenre === "rpg" || targetGenre === "role-playing") {
        return or(
          sql`lower(array_to_string(${games.genres}, '|')) LIKE '%rpg%'`,
          sql`lower(array_to_string(${games.genres}, '|')) LIKE '%role-playing%'`
        )!;
      }
      const pattern = `%${escapeLikePattern(targetGenre)}%`;
      return sql`lower(array_to_string(${games.genres}, '|')) LIKE ${pattern} ESCAPE '\\'`;
    });
    conditions.push(or(...genreBranches)!);
  }

  if (filters.coopOnly || filters.mode === "coop_party") {
    conditions.push(
      sql`array_to_string(${games.gameModes}, '|') ~* '(co-op|co-operative|multiplayer)'`
    );
  }
  if (filters.mode === "free_demos") conditions.push(eq(games.hasDemo, true));
  if (filters.mode === "physical_editions") conditions.push(eq(games.hasPhysical, true));
  if (filters.mode === "top_rated") {
    conditions.push(gte(games.effectiveQualityScore, 80));
  }
  if (filters.mode === "on_sale") {
    conditions.push(gt(games.bestDiscountPct, 0));
    conditions.push(eq(games.isDiscountSpam, false));
  }
  if (filters.mode === "short_picks") {
    conditions.push(sql`(${games.hltbMainH} IS NULL OR ${games.hltbMainH} <= 20)`);
  }
  if (filters.mode === "import_exclusives") {
    conditions.push(
      sql`'JP' = ANY(${games.regionsAvailable}) AND NOT ('US' = ANY(${games.regionsAvailable}) OR 'EU' = ANY(${games.regionsAvailable}))`
    );
  }
  if (filters.mode === "new_releases") {
    conditions.push(
      sql`COALESCE(${games.switchReleaseYear}, ${games.firstReleaseYear}, 0) >= 2024`
    );
  }
  if (filters.mode === "switch2_picks") {
    conditions.push(
      sql`(${games.targetConsole} IN ('switch2', 'both') OR ${games.hasSwitch2Upgrade} = true)`
    );
  }

  if (!directSearchQuery && advisoryRelevance?.requireTasteMatch) {
    const avoidExpanded = expandSqlTagSynonyms(
      advisoryRelevance.avoidTags ?? []
    ).slice(0, 12);
    if (avoidExpanded.length > 0) {
      const avoidArr = sql`ARRAY[${sql.join(avoidExpanded.map((s) => sql`${s}`), sql`, `)}]::text[]`;
      conditions.push(
        sql`NOT EXISTS (SELECT 1 FROM unnest(${games.genres} || ${games.mechanicsTags} || ${games.keywords}) AS _av WHERE lower(_av) = ANY(${avoidArr}))`
      );
    }

    const refTags = (advisoryRelevance.referenceRows ?? []).flatMap((r) => [
      ...r.mechanicsTags,
      ...r.genres,
    ]);
    const combinedDesired = [
      ...(advisoryRelevance.desiredTags ?? []),
      ...(advisoryRelevance.desiredTags && advisoryRelevance.desiredTags.length > 0
        ? []
        : refTags),
    ];
    const expandedDesired = expandSqlTagSynonyms(combinedDesired);
    const specificDesired = expandedDesired.filter(
      (t) => !GENERIC_BROAD_TAGS.has(t)
    );
    const requiredTags = (
      specificDesired.length > 0 ? specificDesired : expandedDesired
    ).slice(0, 14);
    const kwTerms = (advisoryRelevance.boostKeywords ?? [])
      .map((k) => k.trim().toLowerCase())
      .filter((k) => k.length >= 3)
      .slice(0, 14);

    const matchBranches: SQL[] = [];
    if (requiredTags.length > 0) {
      const reqArr = sql`ARRAY[${sql.join(requiredTags.map((s) => sql`${s}`), sql`, `)}]::text[]`;
      matchBranches.push(
        sql`EXISTS (SELECT 1 FROM unnest(${games.genres} || ${games.mechanicsTags} || ${games.keywords}) AS _mt WHERE lower(_mt) = ANY(${reqArr}))`
      );
      for (const term of requiredTags.slice(0, 8)) {
        if (term.length < 4) continue;
        const likePat = `%${escapeLikePattern(term)}%`;
        matchBranches.push(
          sql`lower(coalesce(${games.title}, '') || ' ' || coalesce(${games.oneLineHook}, '') || ' ' || coalesce(left(${games.summary}, 280), '')) LIKE ${likePat} ESCAPE '\\'`
        );
      }
    }
    for (const kw of kwTerms) {
      const kwPat = `%${escapeLikePattern(kw)}%`;
      matchBranches.push(
        sql`lower(coalesce(${games.title}, '') || ' ' || coalesce(${games.oneLineHook}, '') || ' ' || coalesce(left(${games.summary}, 280), '')) LIKE ${kwPat} ESCAPE '\\'`
      );
    }
    if (matchBranches.length > 0) {
      conditions.push(or(...matchBranches)!);
    }
  }

  return and(...conditions)!;
}

function buildSqlTasteBoostExpression(
  libraryRows: CatalogGameRow[],
  library: LibraryEntry[],
  filters: DiscoverFilters,
  desiredTags?: string[],
  boostKeywords?: string[],
  avoidTags?: string[],
  referenceRows: CatalogGameRow[] = []
): SQL | null {
  const rowById = new Map(libraryRows.map((r) => [r.id, r]));
  const rowByCanon = new Map(libraryRows.map((r) => [r.canonicalGameId, r]));
  const rowByNormTitle = new Map(libraryRows.map((r) => [r.normalizedTitle, r]));

  const lovedIgdbIds = new Set<number>();
  const lovedSimilarIgdbIds = new Set<number>();
  const ownedIgdbIds = new Set<number>();
  const ownedSimilarIgdbIds = new Set<number>();
  const lovedTags = new Set<string>();
  const ownedTags = new Set<string>();
  const dislikedRawTags = new Set<string>();

  for (const entry of library) {
    const row =
      rowById.get(entry.gameId) ??
      rowByCanon.get(entry.canonicalGameId) ??
      rowByNormTitle.get(normalizeText(entry.title));
    if (!row) continue;

    const tags = expandSqlTagSynonyms([...row.mechanicsTags, ...row.genres]);

    if (entry.status === "loved") {
      if (row.igdbId && Number.isSafeInteger(row.igdbId) && row.igdbId > 0 && row.igdbId <= PG_INT32_MAX) {
        lovedIgdbIds.add(row.igdbId);
      }
      for (const sid of row.similarIgdbIds) {
        if (Number.isSafeInteger(sid) && sid > 0 && sid <= PG_INT32_MAX) {
          lovedSimilarIgdbIds.add(sid);
        }
      }
      for (const t of tags) lovedTags.add(t);
    } else if (entry.status === "owned") {
      if (row.igdbId && Number.isSafeInteger(row.igdbId) && row.igdbId > 0 && row.igdbId <= PG_INT32_MAX) {
        ownedIgdbIds.add(row.igdbId);
      }
      for (const sid of row.similarIgdbIds) {
        if (Number.isSafeInteger(sid) && sid > 0 && sid <= PG_INT32_MAX) {
          ownedSimilarIgdbIds.add(sid);
        }
      }
      for (const t of tags) ownedTags.add(t);
    } else if (entry.status === "disliked") {
      for (const t of row.mechanicsTags) {
        const lower = t.trim().toLowerCase();
        if (lower) dislikedRawTags.add(lower);
      }
    }
  }

  for (const refRow of referenceRows) {
    if (refRow.igdbId && Number.isSafeInteger(refRow.igdbId) && refRow.igdbId > 0 && refRow.igdbId <= PG_INT32_MAX) {
      lovedIgdbIds.add(refRow.igdbId);
    }
    for (const sid of refRow.similarIgdbIds) {
      if (Number.isSafeInteger(sid) && sid > 0 && sid <= PG_INT32_MAX) {
        lovedSimilarIgdbIds.add(sid);
      }
    }
    for (const t of expandSqlTagSynonyms([...refRow.mechanicsTags, ...refRow.genres])) {
      lovedTags.add(t);
    }
  }

  const prefTags = Array.from(lovedTags.size > 0 ? lovedTags : ownedTags).slice(0, 28);
  const prefTagSet = new Set(prefTags);
  const vibeTags = expandSqlTagSynonyms([
    ...(filters.starterVibes ?? []),
    ...(desiredTags ?? []),
  ]).slice(0, 16);
  for (const vt of vibeTags) prefTagSet.add(vt);

  const dislikedTags = expandSqlTagSynonyms([
    ...Array.from(dislikedRawTags),
    ...(avoidTags ?? []),
  ])
    .filter((t) => !prefTagSet.has(t))
    .slice(0, 16);
  const lovedIds = Array.from(
    lovedIgdbIds.size > 0 ? lovedIgdbIds : ownedIgdbIds
  ).slice(0, 40);
  const lovedSimilar = Array.from(
    lovedSimilarIgdbIds.size > 0 ? lovedSimilarIgdbIds : ownedSimilarIgdbIds
  ).slice(0, 80);
  const kwList = (boostKeywords ?? [])
    .map((k) => k.trim().toLowerCase())
    .filter((k) => k.length >= 3)
    .slice(0, 16);

  const toIntArr = (arr: number[]) =>
    sql`ARRAY[${sql.join(arr.map((n) => sql`${Math.trunc(n)}`), sql`, `)}]::int[]`;
  const toTextArr = (arr: string[]) =>
    sql`ARRAY[${sql.join(arr.map((s) => sql`${s}`), sql`, `)}]::text[]`;

  const terms: SQL[] = [];
  if (lovedSimilar.length > 0) {
    terms.push(
      sql`(CASE WHEN ${games.igdbId} = ANY(${toIntArr(lovedSimilar)}) THEN 24.0 ELSE 0 END)`
    );
  }
  if (lovedIds.length > 0) {
    terms.push(
      sql`(CASE WHEN ${games.similarIgdbIds} && ${toIntArr(lovedIds)} THEN 18.0 ELSE 0 END)`
    );
  }
  if (prefTags.length > 0) {
    terms.push(
      sql`((SELECT LEAST(4, count(*))::real FROM unnest(${games.mechanicsTags} || ${games.genres}) AS _pt WHERE lower(_pt) = ANY(${toTextArr(prefTags)})) * 8.5)`
    );
  }
  if (vibeTags.length > 0) {
    terms.push(
      sql`((SELECT LEAST(4, count(*))::real FROM unnest(${games.mechanicsTags} || ${games.genres} || ${games.keywords}) AS _vt WHERE lower(_vt) = ANY(${toTextArr(vibeTags)})) * 13.5)`
    );
  }
  if (kwList.length > 0) {
    const kwCases = kwList.map((kw) => {
      const kwPat = `%${escapeLikePattern(kw)}%`;
      return sql`(CASE WHEN lower(coalesce(${games.title}, '') || ' ' || coalesce(${games.oneLineHook}, '') || ' ' || coalesce(left(${games.summary}, 280), '')) LIKE ${kwPat} ESCAPE '\\' THEN 16.0 ELSE 0 END)`;
    });
    terms.push(sql`LEAST(48.0, ${sql.join(kwCases, sql` + `)})`);
  }
  if (dislikedTags.length > 0) {
    terms.push(
      sql`(CASE WHEN EXISTS (SELECT 1 FROM unnest(${games.mechanicsTags} || ${games.genres}) AS _dt WHERE lower(_dt) = ANY(${toTextArr(dislikedTags)})) THEN -18.0 ELSE 0 END)`
    );
  }

  if (terms.length === 0) return null;
  return sql`(${sql.join(terms, sql` + `)})`;
}

function buildDiscoverSqlOrderBy(
  filters: DiscoverFilters,
  sortBy: SortOrder,
  tasteBoostSql: SQL | null = null
): SQL[] {
  if (sortBy === "highest_match") {
    return tasteBoostSql
      ? [sql`${tasteBoostSql} DESC`, desc(games.effectiveQualityScore), asc(games.id)]
      : [desc(games.effectiveQualityScore), asc(games.id)];
  }
  if (sortBy === "lowest_match") {
    return tasteBoostSql
      ? [sql`${tasteBoostSql} ASC`, asc(games.effectiveQualityScore), asc(games.id)]
      : [asc(games.effectiveQualityScore), asc(games.id)];
  }
  if (sortBy === "top_rated") {
    return [desc(games.effectiveQualityScore), asc(games.id)];
  }
  if (sortBy === "hidden_gems") {
    return [desc(games.hiddenGemScore), desc(games.effectiveQualityScore)];
  }
  if (sortBy === "lowest_price") {
    return [
      sql`COALESCE(${games.lowestSaleUsdEquiv}, ${games.lowestPriceUsdEquiv}, 9999) ASC`,
      desc(games.effectiveQualityScore),
    ];
  }
  if (sortBy === "biggest_discount") {
    return [desc(games.bestDiscountPct), desc(games.effectiveQualityScore)];
  }
  if (sortBy === "shortest") {
    return [
      sql`COALESCE(${games.hltbMainH}, 999) ASC`,
      desc(games.effectiveQualityScore),
    ];
  }
  if (sortBy === "newest" || filters.mode === "new_releases") {
    return [
      sql`COALESCE(${games.switchReleaseYear}, ${games.firstReleaseYear}, 0) DESC`,
      tasteBoostSql
        ? sql`(${games.effectiveQualityScore} * 0.5 + ${tasteBoostSql}) DESC`
        : desc(games.effectiveQualityScore),
    ];
  }
  if (filters.mode === "hidden_gems") {
    const tasteTerm = tasteBoostSql ? sql` + (${tasteBoostSql} * 0.8)` : sql``;
    return [
      sql`(${games.effectiveQualityScore} * 0.35 + ((${games.hiddenGemScore} + 1.5) / 4.0) * 45.0 + (CASE WHEN ${games.isDiscountSpam} THEN 0 ELSE ${games.bestDiscountPct}::real * 0.05 END) + CASE WHEN ${games.hasDemo} THEN 1.5 ELSE 0 END${tasteTerm}) DESC`,
      desc(games.hiddenGemScore),
      desc(games.effectiveQualityScore),
    ];
  }
  if (filters.mode === "on_sale") {
    const tasteTerm = tasteBoostSql ? sql` + (${tasteBoostSql} * 0.7)` : sql``;
    return [
      sql`(${games.effectiveQualityScore} * 0.35 + ((${games.hiddenGemScore} + 1.5) / 4.0) * 15.0 + (CASE WHEN ${games.isDiscountSpam} THEN 0 ELSE ${games.bestDiscountPct}::real * 0.20 END) + CASE WHEN ${games.hasDemo} THEN 6.0 ELSE 0 END${tasteTerm}) DESC`,
      desc(games.bestDiscountPct),
      desc(games.effectiveQualityScore),
    ];
  }
  if (filters.mode === "top_rated") {
    const tasteTerm = tasteBoostSql ? sql` + (${tasteBoostSql} * 0.7)` : sql``;
    return [
      sql`(${games.effectiveQualityScore} * 0.72 + ((${games.hiddenGemScore} + 1.5) / 4.0) * 12.0 + (CASE WHEN ${games.isDiscountSpam} THEN 0 ELSE ${games.bestDiscountPct}::real * 0.04 END) + CASE WHEN ${games.hasDemo} THEN 1.2 ELSE 0 END - CASE WHEN ${games.isCloudVersion} THEN 20 ELSE 0 END${tasteTerm}) DESC`,
      desc(games.effectiveQualityScore),
    ];
  }
  const tasteTerm = tasteBoostSql ? sql` + ${tasteBoostSql}` : sql``;
  return [
    sql`(${games.effectiveQualityScore} * 0.52 + ((${games.hiddenGemScore} + 1.5) / 4.0) * 23.0 + (CASE WHEN ${games.isDiscountSpam} THEN 0 ELSE ${games.bestDiscountPct}::real * 0.075 END) + (CASE WHEN ${games.hltbMainH} IS NOT NULL AND COALESCE(${games.lowestSaleUsdEquiv}, ${games.lowestPriceUsdEquiv}, 40) > 0 THEN LEAST(1.0, LEAST(${games.hltbMainH}, 50.0) / GREATEST(COALESCE(${games.lowestSaleUsdEquiv}, ${games.lowestPriceUsdEquiv}, 40.0), 5.0) / 2.5) * 5.25 ELSE 1.575 END) + CASE WHEN ${games.hasDemo} THEN 2.25 ELSE 0 END - CASE WHEN ${games.isCloudVersion} THEN 22.75 ELSE 0 END${tasteTerm}) DESC`,
    asc(games.id),
  ];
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
  const db = getDb();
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

  const useSqlOffset = !rawQ && offset >= 250;
  const sqlOffset = useSqlOffset ? offset : 0;
  const candidateLimit = rawQ
    ? Math.min(350, Math.max(limit + 80, 160))
    : useSqlOffset
      ? Math.min(240, limit + 40)
      : Math.min(350, Math.max(offset + limit + 60, 120));

  const [countRes, rows] = await Promise.all([
    withTransientDbRetry(() =>
      db
        .select({
          cnt: sql<number>`count(DISTINCT ${games.canonicalGameId})::int`,
        })
        .from(games)
        .where(whereClause)
    ),
    withTransientDbRetry(() =>
      db
        .select(GAME_CATALOG_PROJECTION)
        .from(games)
        .where(whereClause)
        .orderBy(...orderBy)
        .limit(candidateLimit)
        .offset(sqlOffset)
    ),
  ]);

  const totalExact = countRes[0]?.cnt ?? rows.length;
  const { pubRows, offerRows } = await hydratePublishersAndOffers(rows);
  const records = mapRawRowsToGameRecords(rows, pubRows, offerRows);

  return {
    candidates: records,
    totalEligibleSql: totalExact,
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
}): Promise<{
  candidates: GameRecord[];
  libraryGames: GameRecord[];
  referenceGames: GameRecord[];
  availableGenres: string[];
  totalEligibleSql: number;
  sqlSliceOffset: number;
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
  const useDeepOffset =
    params.page >= 5 && (!params.directSearchQuery || params.page >= 8);
  let effectiveSliceOffset = useDeepOffset ? startIndex : 0;
  const candidateLimit = useDeepOffset
    ? params.pageSize
    : Math.min(400, Math.max(240, params.page * params.pageSize + 140));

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

  if (useDeepOffset && totalEligibleSql > 0 && candidateRows.length === 0) {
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
    excludedShelvesInSql: Boolean(
      (params.excludeGameIds && params.excludeGameIds.length > 0) ||
        (params.excludeCanonicalIds && params.excludeCanonicalIds.length > 0)
    ),
  };
}
