import { and, asc, desc, eq, ne, or, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/db/client";
import { gameEshopOffers, games } from "@/db/schema";
import {
  GAME_CATALOG_PROJECTION,
  withTransientDbRetry,
  type CatalogGameRow,
} from "./loader";
import { normalizeText } from "../ranking/text";
import { ACRONYM_ALIASES, SEARCH_NOISE_WORDS } from "../searchMatch";

export const PG_INT32_MAX = 2_147_483_647;

/**
 * Escapes LIKE/ILIKE metacharacters so user search input cannot trigger
 * exponential wildcard backtracking in PostgreSQL pattern matching.
 */
export function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, "\\$&");
}

/**
 * Excludes stale sync rows and standalone DLC passes/upgrade packs while keeping
 * active base titles and complete editions eligible for discovery and search.
 */
export function buildNotStandaloneDlcCondition(): SQL {
  return and(
    eq(games.isStale, false),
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

/**
 * Looks up top reference rows matching a prompt reference title (e.g.
 * "games like Hollow Knight") so SQL taste scoring mirrors in-memory scoring.
 */
export async function lookupVirtualReferenceRows(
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
