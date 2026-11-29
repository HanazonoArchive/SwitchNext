import type {
  DiscoverFilters,
  DiscoveryMode,
  GameRecord,
  LibraryEntry,
  ProductionTier,
  RankedGame,
  ReleaseOrigin,
  ScoreBreakdown,
  SlopRisk,
} from "./types";

const BAYESIAN_PRIOR_M = 25;
const BAYESIAN_MEAN_C = 73;
const UNREVIEWED_PRIOR = 45;

const STOPWORDS = new Set([
  "the",
  "a",
  "an",
  "of",
  "and",
  "for",
  "in",
  "to",
  "edition",
  "deluxe",
  "ultimate",
  "complete",
  "definitive",
  "switch",
  "nintendo",
  "hd",
  "remastered",
  "remake",
  "pro",
  "simulator",
  "game",
  "ii",
  "iii",
  "iv",
]);

export function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .replace(/[™®©]/g, "")
    .replace(/['’`]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokenizeNormalized(input: string): string[] {
  return normalizeText(input)
    .split(" ")
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

/**
 * Beta-Binomial Empirical Bayes shrinkage estimator for publisher legitimacy.
 * Prior alpha0=1.5, beta0=3.5 protects small 1-title indies (e.g. ConcernedApe)
 * while heavily shrinking high-volume unreviewed shovelware mills toward 0.
 */
export function computePublisherLegitimacyEB(
  validatedTitles: number,
  totalTitles: number,
  alpha0 = 1.5,
  beta0 = 3.5
): { legitimacyEb: number; isSlopMill: boolean } {
  const safeTotal = Math.max(0, totalTitles);
  const safeValid = Math.max(0, Math.min(validatedTitles, safeTotal));
  const legitimacyEb = (safeValid + alpha0) / (safeTotal + alpha0 + beta0);
  const isSlopMill = safeTotal >= 8 && legitimacyEb < 0.15;
  return { legitimacyEb, isSlopMill };
}

/**
 * Wilson Score Lower Bound (95% confidence by default, z=1.96).
 */
export function wilsonLowerBound(
  successes: number,
  total: number,
  z = 1.96
): number {
  if (total <= 0) return 0;
  const p = Math.max(0, Math.min(1, successes / total));
  const z2 = z * z;
  const denom = 1 + z2 / total;
  const center = p + z2 / (2 * total);
  const margin = z * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total);
  return Math.max(0, (center - margin) / denom);
}

/**
 * Day-1 + Rolling Discount-Spam Detector.
 * Uses Wilson lower bound when >=10 days of price history exist,
 * and falls back to Day-1 deep discount + zero external footprint check.
 */
export function detectDiscountSpam(params: {
  bestDiscountPct: number;
  criticCount: number;
  userCount: number;
  wikiPageviews30d: number;
  obsDays90d?: number;
  deepSaleDays90d?: number;
}): boolean {
  const noExternalValidation =
    params.criticCount === 0 &&
    params.userCount < 5 &&
    params.wikiPageviews30d < 200;
  if (!noExternalValidation) return false;

  const obs = params.obsDays90d ?? 1;
  const deepDays = params.deepSaleDays90d ?? (params.bestDiscountPct >= 75 ? 1 : 0);
  if (obs >= 10) {
    return wilsonLowerBound(deepDays, obs, 1.96) >= 0.6;
  }
  return params.bestDiscountPct >= 75;
}

export function jaroWinkler(s1: string, s2: string): number {
  const a = normalizeText(s1);
  const b = normalizeText(s2);
  if (!a || !b) return 0;
  if (a === b) return 1;

  const matchDist = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const aMatches = new Array<boolean>(a.length).fill(false);
  const bMatches = new Array<boolean>(b.length).fill(false);

  let matches = 0;
  for (let i = 0; i < a.length; i++) {
    const start = Math.max(0, i - matchDist);
    const end = Math.min(i + matchDist + 1, b.length);
    for (let j = start; j < end; j++) {
      if (bMatches[j] || a[i] !== b[j]) continue;
      aMatches[i] = true;
      bMatches[j] = true;
      matches++;
      break;
    }
  }
  if (matches === 0) return 0;

  let t = 0;
  let k = 0;
  for (let i = 0; i < a.length; i++) {
    if (!aMatches[i]) continue;
    while (!bMatches[k]) k++;
    if (a[i] !== b[k]) t++;
    k++;
  }
  const jaro =
    (matches / a.length + matches / b.length + (matches - t / 2) / matches) / 3;

  let prefix = 0;
  for (let i = 0; i < Math.min(4, a.length, b.length); i++) {
    if (a[i] === b[i]) prefix++;
    else break;
  }
  return jaro + prefix * 0.1 * (1 - jaro);
}

export function tokenJaccard(aTokens: string[], bTokens: string[]): number {
  if (aTokens.length === 0 || bTokens.length === 0) return 0;
  const setA = new Set(aTokens);
  const setB = new Set(bTokens);
  let intersection = 0;
  for (const t of setA) {
    if (setB.has(t)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function softTokenJaccard(aTokens: string[], bTokens: string[]): number {
  if (aTokens.length === 0 || bTokens.length === 0) return 0;
  let softMatches = 0;
  for (const ta of aTokens) {
    let best = 0;
    for (const tb of bTokens) {
      if (ta === tb) {
        best = 1;
        break;
      }
      const sim = jaroWinkler(ta, tb);
      if (sim >= 0.8 && sim > best) best = sim;
    }
    softMatches += best;
  }
  const union = aTokens.length + bTokens.length - softMatches;
  return union <= 0 ? 0 : Math.min(1, softMatches / union);
}

/**
 * Asymmetric Fake Clone Detector:
 * Flags unreviewed titles mimicking high-profile games from a different publisher/franchise.
 */
export function detectCloneRisk(
  candidate: {
    title: string;
    publisherName: string | null;
    franchiseId: number | null;
    criticCount: number;
    wikiPageviews30d: number;
  },
  topReferenceTitles: Array<{
    title: string;
    publisherName: string | null;
    franchiseId: number | null;
  }>
): { cloneRiskScore: number; cloneTargetTitle: string | null } {
  if (candidate.criticCount >= 3 || candidate.wikiPageviews30d >= 200) {
    return { cloneRiskScore: 0, cloneTargetTitle: null };
  }
  const candTokens = tokenizeNormalized(candidate.title);
  const candPub = normalizeText(candidate.publisherName ?? "");

  let maxSim = 0;
  let targetTitle: string | null = null;

  for (const ref of topReferenceTitles) {
    const refPub = normalizeText(ref.publisherName ?? "");
    if (candPub && refPub && candPub === refPub) continue;
    if (
      candidate.franchiseId != null &&
      ref.franchiseId != null &&
      candidate.franchiseId === ref.franchiseId
    ) {
      continue;
    }

    const refTokens = tokenizeNormalized(ref.title);
    const jw = jaroWinkler(candidate.title, ref.title);
    const softJac = softTokenJaccard(candTokens, refTokens);
    const combined = 0.55 * jw + 0.45 * softJac;

    if (combined > maxSim) {
      maxSim = combined;
      targetTitle = ref.title;
    }
  }

  if (maxSim < 0.72) {
    return { cloneRiskScore: 0, cloneTargetTitle: null };
  }
  return {
    cloneRiskScore: Number(Math.min(1, maxSim).toFixed(3)),
    cloneTargetTitle: targetTitle,
  };
}

/**
 * Release-Origin Classifier separating modern originals, modern ports/remasters
 * (e.g. Dying Light), and barebones retro reissues (e.g. Arcade Archives).
 */
export function classifyReleaseOrigin(params: {
  firstReleaseYear: number | null;
  switchReleaseYear: number | null;
  criticCount: number;
  title: string;
  keywords?: string[];
}): ReleaseOrigin {
  const firstYear = params.firstReleaseYear;
  const switchYear = params.switchReleaseYear ?? firstYear;
  if (!firstYear || !switchYear) return "modern_original";

  const ageGap = switchYear - firstYear;
  if (ageGap <= 3) return "modern_original";

  const lowerTitle = params.title.toLowerCase();
  const isArcadeArchive =
    lowerTitle.includes("arcade archives") ||
    lowerTitle.includes("aca neogeo") ||
    lowerTitle.includes("g-mode archives");
  if (isArcadeArchive) return "retro_reissue";

  const kwText = (params.keywords ?? []).join(" ").toLowerCase();
  const isVerifiedRemaster =
    lowerTitle.includes("remaster") ||
    lowerTitle.includes("remake") ||
    lowerTitle.includes("definitive") ||
    lowerTitle.includes("royal") ||
    kwText.includes("remaster") ||
    kwText.includes("remake");

  if (ageGap < 15 || params.criticCount >= 5 || isVerifiedRemaster) {
    return "modern_port_or_remaster";
  }
  return "retro_reissue";
}

/**
 * Bayesian Weighted Quality Score Q(g) + Bounded Post-Launch Redemption Q_eff(g).
 */
export function computeBayesianAndEffectiveQuality(params: {
  criticScore: number | null;
  criticCount: number;
  userScore: number | null;
  userCount: number;
  postLaunchRedemption: boolean;
}): { bayesianScore: number; effectiveQualityScore: number } {
  const cCount = Math.max(0, params.criticCount);
  const uCount = Math.max(0, params.userCount);
  const effectiveVolume = cCount * 2 + uCount;

  if (effectiveVolume === 0) {
    return {
      bayesianScore: UNREVIEWED_PRIOR,
      effectiveQualityScore: UNREVIEWED_PRIOR,
    };
  }

  let weightedSum = 0;
  let weightTotal = 0;
  if (params.criticScore != null && cCount > 0) {
    weightedSum += params.criticScore * (cCount * 2);
    weightTotal += cCount * 2;
  }
  if (params.userScore != null && uCount > 0) {
    weightedSum += params.userScore * uCount;
    weightTotal += uCount;
  }
  const rawAvg = weightTotal > 0 ? weightedSum / weightTotal : UNREVIEWED_PRIOR;

  const bayesianScore =
    (effectiveVolume / (effectiveVolume + BAYESIAN_PRIOR_M)) * rawAvg +
    (BAYESIAN_PRIOR_M / (effectiveVolume + BAYESIAN_PRIOR_M)) * BAYESIAN_MEAN_C;

  let effectiveQualityScore = bayesianScore;

  const hasStrongPlayerDelta =
    params.userScore != null &&
    params.criticScore != null &&
    params.userScore - params.criticScore >= 12 &&
    uCount >= 30;

  if (params.postLaunchRedemption || hasStrongPlayerDelta) {
    const eta = Math.min(0.5, 0.25 + 0.25 * Math.min(1, uCount / 150));
    const postTarget = Math.min(
      96,
      Math.max(bayesianScore + 6, params.userScore ?? bayesianScore + 8)
    );
    effectiveQualityScore = Math.max(
      bayesianScore,
      (1 - eta) * bayesianScore + eta * postTarget
    );
  }

  return {
    bayesianScore: Number(bayesianScore.toFixed(2)),
    effectiveQualityScore: Number(effectiveQualityScore.toFixed(2)),
  };
}

/**
 * Logistic Craft & Legitimacy Score L_craft in [0, 100].
 * High-craft pixel indies like Stardew Valley score >90 while AI slop / asset flips score <35.
 */
export function computeCraftLegitimacyScore(params: {
  criticCount: number;
  userCount: number;
  wikiPageviews30d: number;
  eshopPopularityRank?: number | null;
  hasPhysical?: boolean;
  publisherLegitimacyEb: number;
  isSlopMill: boolean;
  effectiveQualityScore: number;
  isDiscountSpam: boolean;
  cloneRiskScore: number;
  slopRisk: SlopRisk;
}): number {
  const x1 = Math.min(1, Math.log1p(Math.max(0, params.criticCount)) / Math.log1p(50));
  const x2 = Math.min(1, Math.log1p(Math.max(0, params.userCount)) / Math.log1p(200));
  const x3 = Math.min(1, Math.log1p(Math.max(0, params.wikiPageviews30d)) / Math.log1p(25000));
  const x4 = Math.max(0, Math.min(1, params.publisherLegitimacyEb));
  const x5 = Math.max(0, Math.min(1, params.effectiveQualityScore / 100));
  const x6 =
    (params.hasPhysical ? 0.5 : 0) +
    (params.eshopPopularityRank != null && params.eshopPopularityRank <= 300 ? 0.5 : 0);

  const pSpam = params.isDiscountSpam ? 1 : 0;
  const pClone = Math.max(0, Math.min(1, params.cloneRiskScore));
  const pSlop =
    params.slopRisk === "high" ? 1 : params.slopRisk === "suspicious" ? 0.5 : 0;
  const pMill = params.isSlopMill && params.criticCount === 0 ? 1 : 0;
  const cleanBonus =
    !params.isDiscountSpam &&
    !params.isSlopMill &&
    params.cloneRiskScore === 0 &&
    params.slopRisk === "none"
      ? 0.65
      : 0;

  const z =
    -1.6 +
    cleanBonus +
    2.2 * x1 +
    1.4 * x2 +
    1.8 * x3 +
    1.5 * x4 +
    1.3 * x5 +
    0.6 * x6 -
    2.4 * pSpam -
    2.8 * pClone -
    2.6 * pSlop -
    1.8 * pMill;

  const score = 100 / (1 + Math.exp(-z));
  return Number(Math.max(0, Math.min(100, score)).toFixed(1));
}

export function inferProductionTier(params: {
  craftLegitimacyScore: number;
  releaseOrigin: ReleaseOrigin;
  criticCount: number;
  wikiPageviews30d: number;
  publisherName: string | null;
  genres?: string[];
  reportedSalesMillions?: number | null;
}): ProductionTier {
  if (params.craftLegitimacyScore < 35) return "suspected_slop";
  if (params.releaseOrigin === "retro_reissue") return "retro_reissue";

  const pub = normalizeText(params.publisherName ?? "");
  const majorPublishers = [
    "nintendo",
    "capcom",
    "square enix",
    "bandai namco",
    "sega",
    "atlus",
    "ubisoft",
    "electronic arts",
    "ea",
    "warner bros",
    "2k",
    "konami",
    "activision",
    "bethesda",
    "microsoft",
    "xbox",
    "sony",
    "cd projekt",
  ];
  const isMajorPub = majorPublishers.some((m) => pub.includes(m));
  const isIndieTagged = (params.genres ?? []).some(
    (g) => g.toLowerCase() === "indie"
  );

  if (
    isMajorPub &&
    !isIndieTagged &&
    (params.criticCount >= 35 ||
      params.wikiPageviews30d >= 20000 ||
      (params.reportedSalesMillions ?? 0) >= 2)
  ) {
    return "aaa";
  }
  if (!isIndieTagged && (params.criticCount >= 20 || isMajorPub)) {
    return "aa";
  }
  return "indie_craft";
}

/**
 * Hidden Gem Index G_gem = z(Q_eff) - lambda * z(ln(1 + mindshare)).
 * Computed strictly across legitimate titles (craftLegitimacyScore >= 50)
 * so unreviewed zero-mindshare slop never skews cohort statistics or impersonates gems.
 */
export function computeHiddenGemScores(
  games: Array<{
    id: number;
    effectiveQualityScore: number;
    craftLegitimacyScore: number;
    wikiPageviews30d: number;
    criticCount: number;
    userCount: number;
  }>,
  lambda = 0.85
): Map<number, number> {
  const result = new Map<number, number>();
  if (games.length === 0) return result;

  const legit = games.filter((g) => g.craftLegitimacyScore >= 50);
  if (legit.length === 0) {
    for (const g of games) result.set(g.id, -3);
    return result;
  }

  const mindshareOf = (g: (typeof games)[number]) =>
    Math.log1p(
      Math.max(0, g.wikiPageviews30d) +
        250 * Math.max(0, g.criticCount) +
        40 * Math.max(0, g.userCount)
    );

  const qVals = legit.map((g) => g.effectiveQualityScore);
  const mVals = legit.map(mindshareOf);

  const mean = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;
  const std = (arr: number[], mu: number) => {
    const v =
      arr.reduce((acc, val) => acc + (val - mu) * (val - mu), 0) / arr.length;
    return Math.sqrt(v) || 1;
  };

  const qMean = mean(qVals);
  const qStd = Math.max(5, std(qVals, qMean));
  const mMean = mean(mVals);
  const mStd = Math.max(1, std(mVals, mMean));

  for (const g of games) {
    if (g.craftLegitimacyScore < 50) {
      result.set(g.id, -3);
      continue;
    }
    const zQ = (g.effectiveQualityScore - qMean) / qStd;
    const zM = (mindshareOf(g) - mMean) / mStd;
    result.set(g.id, Number((zQ - lambda * zM).toFixed(3)));
  }

  return result;
}

const MECHANIC_PATTERNS: Array<[RegExp, string]> = [
  [/open[\s-]*world/, "open world"],
  [/\brhythm(?:\s+game|\s+action)?\b|\bmusic\s+game\b|\bvocaloid\b|\btracklist\b|\bchoreograph/, "rhythm"],
  [/\bexploration\b|\bexplore\b/, "exploration"],
  [/\bcraft(?:ing)?\b|\bbuild(?:ing)?\b|\bcamper van\b/, "crafting"],
  [/\bsurvival\b|\bsurvive\b/, "survival"],
  [/\bmetroidvania\b|\binterconnected\b/, "metroidvania"],
  [/\broguelike\b|\broguelite\b|\brun-based\b/, "roguelike"],
  [/\bdeckbuild|\bcard battl/, "deckbuilder"],
  [/\bturn[\s-]*based\b/, "turn-based"],
  [/\btactical\b|\btactics\b/, "tactics"],
  [/\bcozy\b|\bwholesome\b|\brelaxing\b|\bpeaceful\b/, "cozy"],
  [/\bfarming\b|\bharvest\b|\bcrop/, "farming"],
  [/\bplatform(?:er|ing)\b/, "platformer"],
  [/\bpuzzle/, "puzzle"],
  [/\bco-op\b|\bmultiplayer\b/, "co-op"],
  [/\bsandbox\b/, "sandbox"],
  [/\bvisual novel\b/, "visual novel"],
  [/\bsouls-?like\b|\bchallenging combat\b|\bparry\b/, "parry combat"],
  [/\bhorror\b|\bsurvival horror\b/, "horror"],
  [/\bspace\b|\bgalaxy\b|\bplanet/, "sci-fi"],
];

export function extractMechanicsFromText(
  title: string,
  summary: string | null | undefined
): string[] {
  const haystack = `${title} ${summary ?? ""}`.toLowerCase();
  const out: string[] = [];
  for (const [rx, label] of MECHANIC_PATTERNS) {
    if (rx.test(haystack)) out.push(label);
    if (out.length >= 6) break;
  }
  return out;
}

function collectWeightedTags(game: GameRecord): Map<string, number> {
  const weights = new Map<string, number>();
  const add = (list: string[], w: number, prefix: string) => {
    for (const raw of list) {
      const k = `${prefix}:${normalizeText(raw)}`;
      if (!k.endsWith(":")) {
        weights.set(k, Math.max(weights.get(k) ?? 0, w));
      }
    }
  };
  const implicitMechanics =
    game.mechanicsTags.length > 0
      ? game.mechanicsTags
      : extractMechanicsFromText(game.title, game.summary ?? game.oneLineHook);
  add(implicitMechanics, 1.5, "m");
  add(game.themes, 1.25, "t");
  add(game.genres, 1.0, "g");
  add(game.perspectives, 0.9, "p");
  add(game.keywords, 0.75, "k");
  return weights;
}

function buildIdfMap(catalog: GameRecord[]): Map<string, number> {
  const df = new Map<string, number>();
  for (const game of catalog) {
    const seen = new Set(collectWeightedTags(game).keys());
    for (const tag of seen) {
      df.set(tag, (df.get(tag) ?? 0) + 1);
    }
  }
  const n = Math.max(1, catalog.length);
  const idf = new Map<string, number>();
  for (const [tag, count] of df.entries()) {
    idf.set(tag, Math.log(1 + n / (1 + count)));
  }
  return idf;
}

function toTfIdfVector(
  game: GameRecord,
  idf: Map<string, number>
): Map<string, number> {
  const raw = collectWeightedTags(game);
  const vec = new Map<string, number>();
  for (const [tag, w] of raw.entries()) {
    vec.set(tag, w * (idf.get(tag) ?? 1));
  }
  return vec;
}

function cosineSimilarityMaps(
  a: Map<string, number>,
  b: Map<string, number>
): { score: number; topOverlap: string[] } {
  if (a.size === 0 || b.size === 0) return { score: 0, topOverlap: [] };
  let dot = 0;
  let normA = 0;
  let normB = 0;
  const contributions: Array<{ tag: string; contrib: number }> = [];

  for (const [k, v] of a.entries()) {
    normA += v * v;
    const bv = b.get(k);
    if (bv !== undefined && v > 0) {
      const c = v * bv;
      dot += c;
      contributions.push({ tag: k.slice(2), contrib: c });
    }
  }
  for (const v of b.values()) {
    normB += v * v;
  }

  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0) return { score: 0, topOverlap: [] };

  contributions.sort((x, y) => y.contrib - x.contrib);
  return {
    score: Math.max(-1, Math.min(1, dot / denom)),
    topOverlap: contributions.slice(0, 4).map((c) => c.tag),
  };
}

function getModeWeights(mode: DiscoveryMode, coldStart: boolean) {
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
  topK?: number;
}

/**
 * Deterministic Stage-2 Math Ranker + Maximal Marginal Relevance (MMR) Diversity Selector.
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
    topK = 35,
  } = options;

  const idf = buildIdfMap(catalogForIdf.length > 0 ? catalogForIdf : candidates);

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

  // Rocchio Taste Vector: u = alpha * avg(Loved) + beta * avg(Owned) - gamma * avg(Disliked)
  const userVec = new Map<string, number>();
  const addAveraged = (group: GameRecord[], weight: number) => {
    if (group.length === 0) return;
    for (const g of group) {
      const vec = toTfIdfVector(g, idf);
      for (const [k, v] of vec.entries()) {
        userVec.set(k, (userVec.get(k) ?? 0) + (weight * v) / group.length);
      }
    }
  };
  addAveraged(lovedGames, 1.0);
  addAveraged(ownedGames, 0.25);
  addAveraged(dislikedGames, -0.75);

  // Add explicit query/cold-start desired & avoided tags
  for (const vibe of [...(filters.starterVibes ?? []), ...desiredTags]) {
    const nv = normalizeText(vibe);
    if (!nv) continue;
    for (const prefix of ["m", "t", "g", "k"]) {
      const key = `${prefix}:${nv}`;
      userVec.set(key, (userVec.get(key) ?? 0) + 2.0 * (idf.get(key) ?? 1.5));
    }
  }
  for (const avoid of avoidTags) {
    const na = normalizeText(avoid);
    if (!na) continue;
    for (const prefix of ["m", "t", "g", "k"]) {
      const key = `${prefix}:${na}`;
      userVec.set(key, (userVec.get(key) ?? 0) - 2.5 * (idf.get(key) ?? 1.5));
    }
  }

  const coldStart =
    lovedGames.length === 0 &&
    desiredTags.length === 0 &&
    (filters.starterVibes?.length ?? 0) === 0;
  const weights = getModeWeights(filters.mode, coldStart);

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

  const candidateVectors = new Map<number, Map<string, number>>();
  const scored: RankedGame[] = [];

  for (const g of candidates) {
    if (
      filters.excludeSameFranchise &&
      g.franchiseId != null &&
      ownedFranchises.has(g.franchiseId)
    ) {
      continue;
    }

    const gVec = toTfIdfVector(g, idf);
    candidateVectors.set(g.id, gVec);

    const { score: cosSim, topOverlap } = cosineSimilarityMaps(userVec, gVec);
    const tasteMatch = coldStart
      ? Math.max(0, Math.min(1, (cosSim + 0.2) / 1.2))
      : Math.max(0, Math.min(1, cosSim));

    // Graph Proximity S_graph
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
    if (pulledBy.length === 0 && lovedGames.length > 0) {
      // Attribute top loved contributor only on meaningful genre/mechanic affinity
      let bestSim = 0;
      let bestLovedTitle = "";
      for (const loved of lovedGames) {
        const s = cosineSimilarityMaps(toTfIdfVector(loved, idf), gVec).score;
        if (s > bestSim) {
          bestSim = s;
          bestLovedTitle = loved.title;
        }
      }
      if (bestSim >= 0.25 && bestLovedTitle) pulledBy.push(bestLovedTitle);
    }
    if (pulledBy.length === 0 && ownedGames.length > 0) {
      let bestSim = 0;
      let bestOwnedTitle = "";
      for (const owned of ownedGames) {
        const s = cosineSimilarityMaps(toTfIdfVector(owned, idf), gVec).score;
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

    // Deal Value V_deal (zeroes out discounts if isDiscountSpam is true)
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
      matchedTags: topOverlap,
    };

    scored.push({ game: g, scores });
  }

  scored.sort((a, b) => b.scores.composite - a.scores.composite);

  // Maximal Marginal Relevance (MMR) Diversity Reranking
  const poolLimit = Math.min(scored.length, 150);
  const remaining = scored.slice(0, poolLimit);
  const selected: RankedGame[] = [];
  const mmrLambda = coldStart ? 0.78 : 0.86;
  const mmrTarget = Math.min(topK, poolLimit);

  while (selected.length < mmrTarget && remaining.length > 0) {
    let bestIdx = 0;
    let bestMmr = -Infinity;

    for (let i = 0; i < remaining.length; i++) {
      const cand = remaining[i];
      const rel = cand.scores.composite / 100;
      let maxSim = 0;
      const cVec = candidateVectors.get(cand.game.id)!;

      for (const chosen of selected) {
        const sVec = candidateVectors.get(chosen.game.id)!;
        let sim = cosineSimilarityMaps(cVec, sVec).score;
        if (
          cand.game.franchiseId != null &&
          chosen.game.franchiseId === cand.game.franchiseId
        ) {
          sim = Math.max(sim, 0.85);
        }
        if (sim > maxSim) maxSim = sim;
      }

      const mmrScore = mmrLambda * rel - (1 - mmrLambda) * maxSim;
      if (mmrScore > bestMmr) {
        bestMmr = mmrScore;
        bestIdx = i;
      }
    }

    selected.push(remaining.splice(bestIdx, 1)[0]);
  }

  // Append remaining items beyond the MMR pool when paginating across the full catalog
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
