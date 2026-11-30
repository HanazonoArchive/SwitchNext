import type {
  DiscoverFilters,
  DiscoveryMode,
  GameRecord,
  LibraryEntry,
  ProductionTier,
  RankedGame,
  ReleaseOrigin,
  ScoreBreakdown,
} from "../types";
import {
  buildIdfMap,
  collectWeightedTags,
  cosineSimilarityMaps,
  normalizeGenreAlias,
  toTfIdfVector,
} from "./text";

function getModeWeights(
  mode: DiscoveryMode,
  coldStart: boolean,
  hasPromptIntent = false
) {
  if (hasPromptIntent) {
    switch (mode) {
      case "hidden_gems":
        return { quality: 0.14, taste: 0.52, graph: 0.12, gem: 0.16, deal: 0.06 };
      case "on_sale":
        return { quality: 0.14, taste: 0.50, graph: 0.10, gem: 0.06, deal: 0.20 };
      default:
        return { quality: 0.16, taste: 0.58, graph: 0.14, gem: 0.06, deal: 0.06 };
    }
  }
  if (coldStart) {
    switch (mode) {
      case "top_rated":
        return { quality: 0.72, taste: 0.08, graph: 0, gem: 0.12, deal: 0.08 };
      case "new_releases":
        return { quality: 0.56, taste: 0.14, graph: 0, gem: 0.18, deal: 0.12 };
      case "hidden_gems":
        return { quality: 0.35, taste: 0.1, graph: 0, gem: 0.45, deal: 0.1 };
      case "on_sale":
        return { quality: 0.35, taste: 0.1, graph: 0, gem: 0.15, deal: 0.4 };
      case "short_picks":
        return { quality: 0.45, taste: 0.15, graph: 0, gem: 0.25, deal: 0.15 };
      case "import_exclusives":
        return { quality: 0.45, taste: 0.1, graph: 0, gem: 0.35, deal: 0.1 };
      default:
        return { quality: 0.52, taste: 0.1, graph: 0, gem: 0.23, deal: 0.15 };
    }
  }

  switch (mode) {
    case "top_rated":
      return { quality: 0.48, taste: 0.28, graph: 0.1, gem: 0.08, deal: 0.06 };
    case "new_releases":
      return { quality: 0.32, taste: 0.38, graph: 0.1, gem: 0.12, deal: 0.08 };
    case "hidden_gems":
      return { quality: 0.18, taste: 0.36, graph: 0.1, gem: 0.28, deal: 0.08 };
    case "on_sale":
      return { quality: 0.2, taste: 0.34, graph: 0.08, gem: 0.1, deal: 0.28 };
    case "short_picks":
      return { quality: 0.24, taste: 0.44, graph: 0.12, gem: 0.1, deal: 0.1 };
    case "import_exclusives":
      return { quality: 0.24, taste: 0.38, graph: 0.1, gem: 0.2, deal: 0.08 };
    default:
      return { quality: 0.24, taste: 0.44, graph: 0.14, gem: 0.1, deal: 0.08 };
  }
}

export interface RankOptions {
  catalogForIdf: GameRecord[];
  candidates: GameRecord[];
  library: LibraryEntry[];
  libraryGamesMap: Map<number, GameRecord>;
  filters: DiscoverFilters;
  desiredTags?: string[];
  avoidTags?: string[];
  boostKeywords?: string[];
  referenceGames?: GameRecord[];
  queryScores?: Map<number, number>;
  topK?: number;
  precomputedIdf?: Map<string, number>;
  getPrecomputedVector?: (g: GameRecord) => Map<string, number>;
}

/**
 * Deterministic Stage-2 Math Ranker + Incremental Maximal Marginal Relevance (MMR) Selector.
 */
export function rankCandidatesWithMMR(options: RankOptions): {
  ranked: RankedGame[];
  coldStart: boolean;
} {
  const {
    catalogForIdf,
    candidates,
    library,
    libraryGamesMap,
    filters,
    desiredTags = [],
    avoidTags = [],
    boostKeywords = [],
    referenceGames = [],
    queryScores,
    topK = 35,
    precomputedIdf,
    getPrecomputedVector,
  } = options;

  const idf =
    precomputedIdf ??
    buildIdfMap(catalogForIdf.length > 0 ? catalogForIdf : candidates);

  const localVectors = new Map<number, Map<string, number>>();
  const getVec = (g: GameRecord): Map<string, number> => {
    if (getPrecomputedVector) return getPrecomputedVector(g);
    const hit = localVectors.get(g.id);
    if (hit) return hit;
    const v = toTfIdfVector(g, idf);
    localVectors.set(g.id, v);
    return v;
  };

  const lovedGames = library
    .filter((e) => e.status === "loved")
    .map((e) => libraryGamesMap.get(e.gameId))
    .filter((g): g is GameRecord => Boolean(g));
  const ownedGames = library
    .filter((e) => e.status === "owned")
    .map((e) => libraryGamesMap.get(e.gameId))
    .filter((g): g is GameRecord => Boolean(g));
  const dislikedGames = library
    .filter((e) => e.status === "disliked")
    .map((e) => libraryGamesMap.get(e.gameId))
    .filter((g): g is GameRecord => Boolean(g));

  // Precompute library vectors once instead of rebuilding per candidate game.
  const lovedVectors = lovedGames.map((g) => ({
    title: g.title,
    vec: getVec(g),
  }));
  const ownedVectors = ownedGames.map((g) => ({
    title: g.title,
    vec: getVec(g),
  }));

  // Rocchio Taste Vector: u = alpha * avg(Loved) + beta * avg(Owned) - gamma * avg(Disliked)
  const userVec = new Map<string, number>();
  const addAveraged = (group: GameRecord[], weight: number) => {
    if (group.length === 0) return;
    for (const g of group) {
      const vec = getVec(g);
      for (const [k, v] of vec.entries()) {
        userVec.set(k, (userVec.get(k) ?? 0) + (weight * v) / group.length);
      }
    }
  };
  addAveraged(lovedGames, 1.0);
  addAveraged(referenceGames, 0.9);
  addAveraged(ownedGames, lovedGames.length > 0 ? 0.35 : 0.85);
  addAveraged(dislikedGames, -0.75);

  const refVectors = referenceGames.map((g) => ({
    title: g.title,
    vec: getVec(g),
  }));

  for (const vibe of [...(filters.starterVibes ?? []), ...desiredTags]) {
    const nv = normalizeGenreAlias(vibe);
    if (!nv) continue;
    for (const prefix of ["m", "t", "g", "k"]) {
      const key = `${prefix}:${nv}`;
      userVec.set(key, (userVec.get(key) ?? 0) + 2.0 * (idf.get(key) ?? 1.5));
    }
  }
  for (const avoid of avoidTags) {
    const na = normalizeGenreAlias(avoid);
    if (!na) continue;
    for (const prefix of ["m", "t", "g", "k"]) {
      const key = `${prefix}:${na}`;
      userVec.set(key, (userVec.get(key) ?? 0) - 2.5 * (idf.get(key) ?? 1.5));
    }
  }

  const hasPromptIntent =
    desiredTags.length > 0 ||
    boostKeywords.length > 0 ||
    referenceGames.length > 0;
  const coldStart =
    lovedGames.length === 0 &&
    ownedGames.length === 0 &&
    !hasPromptIntent &&
    (filters.starterVibes?.length ?? 0) === 0;
  const weights = getModeWeights(filters.mode, coldStart, hasPromptIntent);
  const hasTasteVector = userVec.size > 0;
  const hasPullCandidates =
    lovedVectors.length > 0 || ownedVectors.length > 0 || refVectors.length > 0;

  const desiredPairs = desiredTags
    .map((t) => ({ raw: t.trim(), norm: normalizeGenreAlias(t) }))
    .filter((x) => Boolean(x.norm));
  const avoidNormSet = new Set(
    avoidTags.map((a) => normalizeGenreAlias(a)).filter(Boolean)
  );
  const boostKeywordsLower = boostKeywords
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean);

  const lovedFranchises = new Set(
    lovedGames
      .map((g) => g.franchiseId)
      .filter((id): id is number => id != null)
  );
  const ownedFranchises = new Set(
    [...lovedGames, ...ownedGames]
      .map((g) => g.franchiseId)
      .filter((id): id is number => id != null)
  );

  const scored: RankedGame[] = [];

  for (const g of candidates) {
    if (
      filters.excludeSameFranchise &&
      g.franchiseId != null &&
      ownedFranchises.has(g.franchiseId)
    ) {
      continue;
    }

    // Skip vector allocation across the full catalog when userVec is empty (cold start).
    const gVec = hasTasteVector || hasPullCandidates ? getVec(g) : null;
    const { score: cosSim, topOverlap } = gVec
      ? cosineSimilarityMaps(userVec, gVec)
      : { score: 0, topOverlap: [] as string[] };

    let matchedPromptTags: string[] = [];
    let tasteMatch = coldStart
      ? Math.max(0, Math.min(1, (cosSim + 0.2) / 1.2))
      : Math.max(0, Math.min(1, cosSim));

    if (hasPromptIntent) {
      const candTagSet = new Set<string>();
      for (const k of collectWeightedTags(g).keys()) {
        candTagSet.add(k.slice(2));
      }
      const hay = `${g.title} ${g.oneLineHook ?? ""} ${g.summary ?? ""}`.toLowerCase();

      let desiredHits = 0;
      const hitLabels: string[] = [];
      for (const pair of desiredPairs) {
        if (candTagSet.has(pair.norm) || hay.includes(pair.raw.toLowerCase())) {
          desiredHits += 1;
          hitLabels.push(pair.raw.toLowerCase());
        }
      }

      let boostHits = 0;
      for (const bk of boostKeywordsLower) {
        if (hay.includes(bk) || candTagSet.has(normalizeGenreAlias(bk))) {
          boostHits += 1;
        }
      }

      let avoidHits = 0;
      for (const av of avoidNormSet) {
        if (candTagSet.has(av)) avoidHits += 1;
      }

      const hasExplicitTerms =
        desiredPairs.length > 0 || boostKeywordsLower.length > 0;
      const tagRatio =
        desiredPairs.length > 0
          ? Math.min(1, desiredHits / Math.min(3.5, desiredPairs.length))
          : 0;
      const kwRatio =
        boostKeywordsLower.length > 0
          ? Math.min(1, boostHits / 2.2)
          : 0;
      const promptFit =
        desiredPairs.length > 0 && boostKeywordsLower.length > 0
          ? Math.min(1, tagRatio * 0.62 + kwRatio * 0.48)
          : desiredPairs.length > 0
            ? tagRatio
            : kwRatio;

      // When only a virtual reference game exists (e.g., "games like ni no kuni"),
      // rely directly on TF-IDF cosine similarity without zeroing via promptFit.
      tasteMatch = hasExplicitTerms
        ? Math.max(
            0,
            Math.min(
              1,
              Math.max(0, cosSim) * 0.35 + promptFit * 0.65 - avoidHits * 0.45
            )
          )
        : Math.max(0, Math.min(1, Math.max(0, cosSim) - avoidHits * 0.45));
      matchedPromptTags = Array.from(new Set([...hitLabels, ...topOverlap])).slice(
        0,
        4
      );
    } else if (queryScores) {
      const qScore = queryScores.get(g.id) ?? 0;
      if (qScore > 0) {
        const qNorm = Math.max(0, Math.min(1, qScore / 100));
        tasteMatch = coldStart
          ? qNorm
          : Math.max(0, Math.min(1, qNorm * 0.8 + Math.max(0, cosSim) * 0.2));
      }
    }

    let graphHits = 0;
    const pulledBy: string[] = [];
    for (const loved of lovedGames) {
      const matchesSimilar =
        (g.igdbId != null && loved.similarIgdbIds.includes(g.igdbId)) ||
        (loved.igdbId != null && g.similarIgdbIds.includes(loved.igdbId));
      if (matchesSimilar) {
        graphHits += 1;
        pulledBy.push(loved.title);
      }
    }
    for (const refGame of referenceGames) {
      const matchesSimilar =
        (g.igdbId != null && refGame.similarIgdbIds.includes(g.igdbId)) ||
        (refGame.igdbId != null && g.similarIgdbIds.includes(refGame.igdbId));
      if (matchesSimilar) {
        graphHits += 0.9;
        pulledBy.push(refGame.title);
      }
    }
    if (lovedGames.length === 0) {
      for (const owned of ownedGames) {
        const matchesSimilar =
          (g.igdbId != null && owned.similarIgdbIds.includes(g.igdbId)) ||
          (owned.igdbId != null && g.similarIgdbIds.includes(owned.igdbId));
        if (matchesSimilar) {
          graphHits += 0.7;
          pulledBy.push(owned.title);
        }
      }
    }
    if (pulledBy.length === 0 && lovedVectors.length > 0 && gVec) {
      let bestSim = 0;
      let bestLovedTitle = "";
      for (const loved of lovedVectors) {
        const s = cosineSimilarityMaps(loved.vec, gVec).score;
        if (s > bestSim) {
          bestSim = s;
          bestLovedTitle = loved.title;
        }
      }
      if (bestSim >= 0.25 && bestLovedTitle) pulledBy.push(bestLovedTitle);
    }
    if (pulledBy.length === 0 && refVectors.length > 0 && gVec) {
      let bestSim = 0;
      let bestRefTitle = "";
      for (const ref of refVectors) {
        const s = cosineSimilarityMaps(ref.vec, gVec).score;
        if (s > bestSim) {
          bestSim = s;
          bestRefTitle = ref.title;
        }
      }
      if (bestSim >= 0.24 && bestRefTitle) pulledBy.push(bestRefTitle);
    }
    if (pulledBy.length === 0 && ownedVectors.length > 0 && gVec) {
      let bestSim = 0;
      let bestOwnedTitle = "";
      for (const owned of ownedVectors) {
        const s = cosineSimilarityMaps(owned.vec, gVec).score;
        if (s > bestSim) {
          bestSim = s;
          bestOwnedTitle = owned.title;
        }
      }
      if (bestSim > 0.28 && bestOwnedTitle) pulledBy.push(bestOwnedTitle);
    }

    let graphPenalties = 0;
    for (const disliked of dislikedGames) {
      if (
        (g.igdbId != null && disliked.similarIgdbIds.includes(g.igdbId)) ||
        (disliked.igdbId != null && g.similarIgdbIds.includes(disliked.igdbId))
      ) {
        graphPenalties += 0.6;
      }
    }
    const graphMatch = Math.max(
      0,
      Math.min(1, graphHits * 0.45 - graphPenalties)
    );

    const qualityNorm = Math.max(0, Math.min(1, g.effectiveQualityScore / 100));
    const gemNorm = Math.max(0, Math.min(1, (g.hiddenGemScore + 1.5) / 4));

    const effectiveDiscount = g.isDiscountSpam ? 0 : g.bestDiscountPct / 100;
    const priceUsd = g.lowestSaleUsdEquiv ?? g.lowestPriceUsdEquiv ?? 40;
    const hoursPerDollar =
      g.hltbMainH && priceUsd > 0
        ? Math.min(1, Math.min(g.hltbMainH, 50) / Math.max(priceUsd, 5) / 2.5)
        : 0.3;
    const demoBonus = g.hasDemo ? 0.15 : 0;
    const cloudPenalty = g.isCloudVersion ? 0.35 : 0;
    const perfPenalty =
      g.switchPerfTier === "compromised" &&
      !(filters.consoleTarget === "switch2" && g.hasSwitch2Upgrade)
        ? 0.18
        : 0;

    const dealValue = Math.max(
      0,
      Math.min(
        1,
        0.5 * effectiveDiscount + 0.35 * hoursPerDollar + demoBonus - cloudPenalty - perfPenalty
      )
    );

    const franchiseBoost =
      !filters.excludeSameFranchise &&
      g.franchiseId != null &&
      lovedFranchises.has(g.franchiseId)
        ? 0.04
        : 0;

    const composite =
      weights.quality * qualityNorm +
      weights.taste * tasteMatch +
      weights.graph * graphMatch +
      weights.gem * gemNorm +
      weights.deal * dealValue +
      franchiseBoost -
      cloudPenalty * 0.5;

    const scores: ScoreBreakdown = {
      composite: Number((composite * 100).toFixed(2)),
      quality: Number((qualityNorm * 100).toFixed(1)),
      tasteMatch: Number((tasteMatch * 100).toFixed(1)),
      graphMatch: Number((graphMatch * 100).toFixed(1)),
      hiddenGem: Number((gemNorm * 100).toFixed(1)),
      dealValue: Number((dealValue * 100).toFixed(1)),
      craftLegitimacy: g.craftLegitimacyScore,
      matchedPulledBy: pulledBy.slice(0, 2),
      matchedTags: matchedPromptTags.length > 0 ? matchedPromptTags : topOverlap,
    };

    scored.push({ game: g, scores });
  }

  scored.sort((a, b) => b.scores.composite - a.scores.composite);

  // Incremental O(K * poolLimit) MMR Diversity Reranking: tracks max similarity to
  // all previously selected items without rescanning already chosen games each step.
  const poolLimit = Math.min(scored.length, 150);
  const remaining = scored.slice(0, poolLimit);
  const selected: RankedGame[] = [];
  const mmrLambda = coldStart ? 0.78 : 0.86;
  const mmrTarget = Math.min(topK, poolLimit);

  const poolVectors = new Map<number, Map<string, number>>();
  const maxSimById = new Map<number, number>();
  for (const item of remaining) {
    poolVectors.set(item.game.id, getVec(item.game));
    maxSimById.set(item.game.id, 0);
  }

  let lastChosen: RankedGame | null = null;
  let lastChosenVec: Map<string, number> | null = null;

  while (selected.length < mmrTarget && remaining.length > 0) {
    let bestIdx = 0;
    let bestMmr = -Infinity;

    for (let i = 0; i < remaining.length; i++) {
      const cand = remaining[i];
      const rel = cand.scores.composite / 100;
      let maxSim = maxSimById.get(cand.game.id) ?? 0;

      if (lastChosen && lastChosenVec) {
        const cVec = poolVectors.get(cand.game.id)!;
        let sim = cosineSimilarityMaps(cVec, lastChosenVec).score;
        if (
          cand.game.franchiseId != null &&
          lastChosen.game.franchiseId === cand.game.franchiseId
        ) {
          sim = Math.max(sim, 0.85);
        }
        if (sim > maxSim) {
          maxSim = sim;
          maxSimById.set(cand.game.id, maxSim);
        }
      }

      const mmrScore = mmrLambda * rel - (1 - mmrLambda) * maxSim;
      if (mmrScore > bestMmr) {
        bestMmr = mmrScore;
        bestIdx = i;
      }
    }

    const chosen = remaining.splice(bestIdx, 1)[0];
    selected.push(chosen);
    lastChosen = chosen;
    lastChosenVec = poolVectors.get(chosen.game.id)!;
  }

  if (selected.length < topK && scored.length > selected.length) {
    const pickedIds = new Set(selected.map((s) => s.game.id));
    for (const item of scored) {
      if (selected.length >= topK) break;
      if (!pickedIds.has(item.game.id)) {
        selected.push(item);
      }
    }
  }

  return { ranked: selected, coldStart };
}

export interface CompactFactPacket {
  id: number;
  title: string;
  year: number | null;
  origin: ReleaseOrigin;
  tier: ProductionTier;
  console: string;
  s2_upg: boolean;
  q: number;
  gem: number;
  taste: number;
  h: number | null;
  reg: string;
  usd: number | null;
  disc: number;
  eng: boolean;
  demo: boolean;
  perf: string;
  redemp: boolean;
  pulled_by: string[];
  tags: string[];
  hook: string | null;
}

export function serializeFactPackets(
  ranked: RankedGame[],
  maxChars = 14000
): { packets: CompactFactPacket[]; approxTokens: number } {
  const packets: CompactFactPacket[] = [];
  let charCount = 2;

  for (const item of ranked) {
    const g = item.game;
    const packet: CompactFactPacket = {
      id: g.id,
      title: g.title,
      year: g.firstReleaseYear,
      origin: g.releaseOrigin,
      tier: g.productionTier,
      console: g.targetConsole,
      s2_upg: g.hasSwitch2Upgrade,
      q: Math.round(g.effectiveQualityScore),
      gem: Math.round(item.scores.hiddenGem),
      taste: Math.round(item.scores.tasteMatch),
      h: g.hltbMainH,
      reg: g.regionsAvailable.join("/"),
      usd: g.lowestSaleUsdEquiv ?? g.lowestPriceUsdEquiv,
      disc: g.isDiscountSpam ? 0 : g.bestDiscountPct,
      eng: g.supportsEnglish,
      demo: g.hasDemo,
      perf: g.switchPerfTier,
      redemp: g.postLaunchRedemption,
      pulled_by: item.scores.matchedPulledBy,
      tags: [...g.mechanicsTags, ...g.genres].slice(0, 5),
      hook: g.oneLineHook ? g.oneLineHook.slice(0, 110) : null,
    };
    const serializedLen = JSON.stringify(packet).length + 1;
    if (charCount + serializedLen > maxChars) break;
    packets.push(packet);
    charCount += serializedLen;
  }

  return {
    packets,
    approxTokens: Math.ceil(charCount / 3.8),
  };
}
