import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb, isDatabaseConfigured } from "@/db/client";
import { games } from "@/db/schema";
import {
  buildFallbackShelves,
  curateWithDeepSeek,
  planQueryWithDeepSeek,
} from "@/lib/deepseek";
import {
  checkIpRateLimit,
  computeDiscoverCacheKey,
  computeShelfCacheKey,
  getCachedDiscover,
  getCachedJson,
  setCachedDiscover,
  setCachedJson,
} from "@/lib/rateLimit";
import { retrieveAndRankCandidates } from "@/lib/retrieval";
import { isAdvisoryPrompt } from "@/lib/searchMatch";
import type {
  DiscoverFilters,
  DiscoverResponse,
  LibraryEntry,
  SortOrder,
} from "@/lib/types";

const DiscoverRequestSchema = z.object({
  filters: z.object({
    consoleTarget: z.enum(["switch1", "switch2"]).default("switch1"),
    mode: z
      .enum([
        "all",
        "balanced",
        "top_rated",
        "new_releases",
        "hidden_gems",
        "on_sale",
        "short_picks",
        "coop_party",
        "free_demos",
        "physical_editions",
        "switch2_picks",
        "import_exclusives",
      ])
      .default("balanced"),
    prompt: z.string().max(500).optional().default(""),
    hideSlop: z.boolean().default(true),
    originFilter: z
      .enum([
        "modern_and_remasters",
        "originals_only",
        "remasters_only",
        "retro_only",
        "all",
      ])
      .default("modern_and_remasters"),
    scaleFilter: z
      .enum(["any", "aaa_only", "aa_only", "aaa_aa", "indie_gems"])
      .default("any"),
    regionFilter: z
      .enum(["ALL", "US_EU", "US", "EU", "JP", "JP_EXCLUSIVE"])
      .default("ALL"),
    requireEnglish: z.boolean().default(false),
    formatFilter: z
      .enum(["any", "physical", "physical_only", "digital", "nso", "delisted"])
      .default("any"),
    requireDemo: z.boolean().default(false),
    hideCloud: z.boolean().default(true),
    excludeSameFranchise: z.boolean().default(false),
    onSaleOnly: z.boolean().default(false),
    maxPriceUsd: z.number().positive().nullable().default(null),
    maxHours: z.number().positive().nullable().default(null),
    minScore: z.number().min(0).max(100).nullable().default(null),
    genre: z.string().nullable().default(null),
    genres: z.array(z.string()).max(30).optional().default([]),
    coopOnly: z.boolean().default(false),
    starterVibes: z.array(z.string()).max(8).optional().default([]),
    modelTier: z
      .enum(["deepseek-flash", "deepseek-v4-pro"])
      .default("deepseek-flash"),
  }),
  library: z
    .array(
      z.object({
        gameId: z.number().int(),
        canonicalGameId: z.string(),
        title: z.string(),
        status: z.enum(["loved", "owned", "disliked"]),
      })
    )
    .max(500)
    .default([]),
  sortBy: z
    .enum([
      "recommended",
      "top_rated",
      "hidden_gems",
      "lowest_price",
      "biggest_discount",
      "shortest",
      "newest",
    ])
    .optional()
    .default("recommended"),
  page: z.number().int().min(1).max(200).optional().default(1),
  pageSize: z.number().int().min(1).max(100).optional().default(48),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = DiscoverRequestSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: "Invalid request fields", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const filters: DiscoverFilters = parsed.data.filters;
  const library: LibraryEntry[] = parsed.data.library;
  const sortBy: SortOrder = parsed.data.sortBy;
  const page = parsed.data.page;
  const pageSize = parsed.data.pageSize;

  const cacheKey = computeDiscoverCacheKey(
    filters,
    library,
    sortBy,
    page,
    pageSize
  );
  const cached = await getCachedDiscover(cacheKey);
  if (cached) {
    return Response.json({
      ...cached,
      meta: { ...cached.meta, cacheHit: true },
    });
  }

  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "local-client";
  const rate = checkIpRateLimit(ip);
  if (!rate.allowed) {
    return Response.json(
      {
        error: `Rate limit exceeded. Try again in ${rate.retryAfterSec}s.`,
      },
      {
        status: 429,
        headers: { "Retry-After": String(rate.retryAfterSec) },
      }
    );
  }

  const rawPrompt = filters.prompt?.trim() ?? "";
  const isDirectSearch = Boolean(rawPrompt) && !isAdvisoryPrompt(rawPrompt);

  const planned =
    rawPrompt && !isDirectSearch
      ? await planQueryWithDeepSeek(rawPrompt)
      : { overrides: {}, usedAi: false };

  let retrieval;
  try {
    retrieval = await retrieveAndRankCandidates({
      library,
      filters,
      overrides: planned.overrides,
      sortBy,
      page,
      pageSize,
    });
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Failed to load catalog from Neon Postgres";
    return Response.json({ error: msg }, { status: 500 });
  }

  const isRecommendedShelfMode =
    !isDirectSearch && filters.mode !== "all" && sortBy === "recommended";
  const shouldCurateShelves = isRecommendedShelfMode && page === 1;

  const curated = shouldCurateShelves
    ? await curateWithDeepSeek({
        ranked: retrieval.topForAi,
        library,
        filters,
        coldStart: retrieval.coldStart,
      })
    : {
        shelves: [],
        usedDeepSeek: false,
        modelUsed: "deterministic-page-browse",
        promptTokensApprox: 0,
      };

  let browseResults = retrieval.ranked;
  let browseTotal = retrieval.totalEligible;
  let effectivePage = retrieval.page;
  let effectiveTotalPages = retrieval.totalPages;

  if (isRecommendedShelfMode) {
    const shelfCacheKey = computeShelfCacheKey(filters, library);
    let shelfIds: number[] = [];
    let shelfCanonicals: string[] = [];

    if (shouldCurateShelves) {
      shelfIds = Array.from(
        new Set(curated.shelves.flatMap((s) => s.picks.map((p) => p.game.id)))
      );
      shelfCanonicals = Array.from(
        new Set(
          curated.shelves.flatMap((s) =>
            s.picks.map((p) => p.game.canonicalGameId)
          )
        )
      );
      await setCachedJson(
        shelfCacheKey,
        { shelfIds, shelfCanonicals },
        24
      );
    } else {
      const cachedShelfIds = await getCachedJson<{
        shelfIds: number[];
        shelfCanonicals: string[];
      }>(shelfCacheKey);
      if (cachedShelfIds) {
        shelfIds = cachedShelfIds.shelfIds;
        shelfCanonicals = cachedShelfIds.shelfCanonicals;
      } else {
        const fallbackShelves = buildFallbackShelves(retrieval.topForAi, filters);
        shelfIds = Array.from(
          new Set(fallbackShelves.flatMap((s) => s.picks.map((p) => p.game.id)))
        );
        shelfCanonicals = Array.from(
          new Set(
            fallbackShelves.flatMap((s) =>
              s.picks.map((p) => p.game.canonicalGameId)
            )
          )
        );
      }
    }

    const shelfIdSet = new Set(shelfIds);
    const shelfCanonSet = new Set(shelfCanonicals);
    const remaining = retrieval.rankedAll.filter(
      (r) =>
        !shelfIdSet.has(r.game.id) &&
        !shelfCanonSet.has(r.game.canonicalGameId)
    );
    browseTotal = remaining.length;
    effectiveTotalPages = Math.max(
      1,
      Math.ceil(browseTotal / retrieval.pageSize)
    );
    effectivePage = Math.max(1, Math.min(page, effectiveTotalPages));
    const start = (effectivePage - 1) * retrieval.pageSize;
    browseResults = remaining.slice(start, start + retrieval.pageSize);
  }

  const response: DiscoverResponse = {
    shelves: curated.shelves,
    browseResults,
    meta: {
      aiCurated: curated.usedDeepSeek || planned.usedAi,
      cacheHit: false,
      totalEligible: retrieval.totalEligible,
      browseTotal,
      availableGenres: retrieval.availableGenres,
      candidatesSentToAi: shouldCurateShelves ? retrieval.topForAi.length : 0,
      promptTokensApprox: curated.promptTokensApprox,
      coldStart: retrieval.coldStart,
      dataSourceMode: retrieval.dataSourceMode,
      page: effectivePage,
      pageSize: retrieval.pageSize,
      totalPages: effectiveTotalPages,
      plannedOverrides: planned.overrides,
    },
  };

  // Persist AI-generated fit summaries onto DB rows that lack an enriched hook yet
  if (curated.usedDeepSeek && isDatabaseConfigured()) {
    try {
      const db = getDb();
      const now = new Date();
      for (const shelf of curated.shelves) {
        for (const pick of shelf.picks) {
          if (!pick.game.oneLineHook && pick.fitSummary) {
            await db
              .update(games)
              .set({
                oneLineHook: pick.fitSummary.slice(0, 140),
                enrichedAt: now,
              })
              .where(and(eq(games.id, pick.game.id), isNull(games.enrichedAt)));
          }
        }
      }
    } catch {
      // Non-fatal DB writeback
    }
  }

  await setCachedDiscover(cacheKey, response, 24);
  return Response.json(response);
}
