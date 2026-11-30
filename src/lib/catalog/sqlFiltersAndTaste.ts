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
import { games } from "@/db/schema";
import type { CatalogGameRow } from "./loader";
import {
  buildNotStandaloneDlcCondition,
  buildSqlSearchCondition,
  escapeLikePattern,
  PG_INT32_MAX,
} from "./sqlSearch";
import { normalizeText } from "../ranking/text";
import type { DiscoverFilters, LibraryEntry, SortOrder } from "../types";

const GENERIC_BROAD_TAGS = new Set(["action", "adventure", "indie"]);

function buildGenuineJpExclusiveSql(): SQL {
  return sql`'JP' = ANY(${games.regionsAvailable}) AND NOT ('US' = ANY(${games.regionsAvailable}) OR 'EU' = ANY(${games.regionsAvailable})) AND COALESCE(${games.summary}, '') !~ '(日本語に対応しておりません|日本語非対応|日本語は含まれておりません|日本語サポートなし)' AND COALESCE(${games.oneLineHook}, '') !~ '(日本語に対応しておりません|日本語非対応|日本語は含まれておりません|日本語サポートなし)' AND (${games.supportsEnglish} = false OR array_to_string(${games.supportedLanguages}, '|') ~* '(^|\\|)(ja|jp|jpn|日本語)([_-]|\\||$)')`;
}

/**
 * Expands genre/mechanic tags with common storefront aliases so SQL array
 * filters match equivalent spellings such as "rpg" and "role-playing".
 */
export function expandSqlTagSynonyms(tags: string[]): string[] {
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

export interface AdvisorySqlRelevance {
  desiredTags?: string[];
  boostKeywords?: string[];
  avoidTags?: string[];
  requireTasteMatch?: boolean;
  referenceRows?: CatalogGameRow[];
}

/**
 * Translates active UI discovery filters, shelf exclusions, search criteria,
 * and advisory prompt constraints into a single parameterized PostgreSQL WHERE clause.
 */
export function buildDiscoverSqlWhere(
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
    conditions.push(buildGenuineJpExclusiveSql());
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
      sql`((${games.lowestSaleUsdEquiv} IS NULL AND ${games.lowestPriceUsdEquiv} IS NULL) OR (CASE WHEN ${games.lowestSaleUsdEquiv} IS NOT NULL AND ${games.lowestPriceUsdEquiv} IS NOT NULL THEN LEAST(${games.lowestSaleUsdEquiv}, ${games.lowestPriceUsdEquiv}) ELSE COALESCE(${games.lowestSaleUsdEquiv}, ${games.lowestPriceUsdEquiv}) END) <= ${filters.maxPriceUsd})`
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
    conditions.push(buildGenuineJpExclusiveSql());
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

/**
 * Builds an additive SQL taste-boost expression from the user's loved/owned library,
 * disliked tags, starter vibes, prompt keywords, and virtual reference games.
 */
export function buildSqlTasteBoostExpression(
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

/**
 * Selects the ORDER BY clauses for paginated SQL discovery according to the active
 * sort order, discovery mode, and optional personalized taste expression.
 */
export function buildDiscoverSqlOrderBy(
  filters: DiscoverFilters,
  sortBy: SortOrder,
  tasteBoostSql: SQL | null = null
): SQL[] {
  if (sortBy === "top_rated") {
    return [desc(games.effectiveQualityScore), asc(games.id)];
  }
  if (sortBy === "hidden_gems") {
    return [desc(games.hiddenGemScore), desc(games.effectiveQualityScore), asc(games.id)];
  }
  if (sortBy === "lowest_price") {
    return [
      sql`LEAST(COALESCE(${games.lowestSaleUsdEquiv}, 9999), COALESCE(${games.lowestPriceUsdEquiv}, 9999)) ASC`,
      desc(games.effectiveQualityScore),
      asc(games.id),
    ];
  }
  if (sortBy === "biggest_discount") {
    return [desc(games.bestDiscountPct), desc(games.effectiveQualityScore), asc(games.id)];
  }
  if (sortBy === "shortest") {
    return [
      sql`COALESCE(${games.hltbMainH}, 999) ASC`,
      desc(games.effectiveQualityScore),
      asc(games.id),
    ];
  }
  if (sortBy === "newest" || filters.mode === "new_releases") {
    return [
      sql`COALESCE(${games.switchReleaseYear}, ${games.firstReleaseYear}, 0) DESC`,
      tasteBoostSql
        ? sql`(${games.effectiveQualityScore} * 0.5 + ${tasteBoostSql}) DESC`
        : desc(games.effectiveQualityScore),
      asc(games.id),
    ];
  }
  if (filters.mode === "hidden_gems") {
    const tasteTerm = tasteBoostSql ? sql` + (${tasteBoostSql} * 0.8)` : sql``;
    return [
      sql`(${games.effectiveQualityScore} * 0.35 + ((${games.hiddenGemScore} + 1.5) / 4.0) * 45.0 + (CASE WHEN ${games.isDiscountSpam} THEN 0 ELSE ${games.bestDiscountPct}::real * 0.05 END) + CASE WHEN ${games.hasDemo} THEN 1.5 ELSE 0 END${tasteTerm}) DESC`,
      desc(games.hiddenGemScore),
      desc(games.effectiveQualityScore),
      asc(games.id),
    ];
  }
  if (filters.mode === "on_sale") {
    const tasteTerm = tasteBoostSql ? sql` + (${tasteBoostSql} * 0.7)` : sql``;
    return [
      sql`(${games.effectiveQualityScore} * 0.35 + ((${games.hiddenGemScore} + 1.5) / 4.0) * 15.0 + (CASE WHEN ${games.isDiscountSpam} THEN 0 ELSE ${games.bestDiscountPct}::real * 0.20 END) + CASE WHEN ${games.hasDemo} THEN 6.0 ELSE 0 END${tasteTerm}) DESC`,
      desc(games.bestDiscountPct),
      desc(games.effectiveQualityScore),
      asc(games.id),
    ];
  }
  if (filters.mode === "top_rated") {
    const tasteTerm = tasteBoostSql ? sql` + (${tasteBoostSql} * 0.7)` : sql``;
    return [
      sql`(${games.effectiveQualityScore} * 0.72 + ((${games.hiddenGemScore} + 1.5) / 4.0) * 12.0 + (CASE WHEN ${games.isDiscountSpam} THEN 0 ELSE ${games.bestDiscountPct}::real * 0.04 END) + CASE WHEN ${games.hasDemo} THEN 1.2 ELSE 0 END - CASE WHEN ${games.isCloudVersion} THEN 20 ELSE 0 END${tasteTerm}) DESC`,
      desc(games.effectiveQualityScore),
      asc(games.id),
    ];
  }
  const tasteTerm = tasteBoostSql ? sql` + ${tasteBoostSql}` : sql``;
  const perfPenaltySql =
    filters.consoleTarget === "switch2"
      ? sql`CASE WHEN ${games.switchPerfTier} = 'compromised' AND ${games.hasSwitch2Upgrade} = false THEN 4.05 ELSE 0 END`
      : sql`CASE WHEN ${games.switchPerfTier} = 'compromised' THEN 4.05 ELSE 0 END`;
  return [
    sql`(${games.effectiveQualityScore} * 0.52 + ((${games.hiddenGemScore} + 1.5) / 4.0) * 23.0 + (CASE WHEN ${games.isDiscountSpam} THEN 0 ELSE ${games.bestDiscountPct}::real * 0.075 END) + (CASE WHEN ${games.hltbMainH} IS NOT NULL AND COALESCE(CASE WHEN ${games.lowestSaleUsdEquiv} IS NOT NULL AND ${games.lowestPriceUsdEquiv} IS NOT NULL THEN LEAST(${games.lowestSaleUsdEquiv}, ${games.lowestPriceUsdEquiv}) ELSE COALESCE(${games.lowestSaleUsdEquiv}, ${games.lowestPriceUsdEquiv}) END, 40) > 0 THEN LEAST(1.0, LEAST(${games.hltbMainH}, 50.0) / GREATEST(COALESCE(CASE WHEN ${games.lowestSaleUsdEquiv} IS NOT NULL AND ${games.lowestPriceUsdEquiv} IS NOT NULL THEN LEAST(${games.lowestSaleUsdEquiv}, ${games.lowestPriceUsdEquiv}) ELSE COALESCE(${games.lowestSaleUsdEquiv}, ${games.lowestPriceUsdEquiv}) END, 40.0), 5.0) / 2.5) * 5.25 ELSE 1.575 END) + CASE WHEN ${games.hasDemo} THEN 2.25 ELSE 0 END - CASE WHEN ${games.isCloudVersion} THEN 22.75 ELSE 0 END - (${perfPenaltySql})${tasteTerm}) DESC`,
    asc(games.id),
  ];
}
