import type { GameRecord } from "../types";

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

const MECHANIC_PATTERNS: Array<[RegExp, string]> = [
  [/open[\s-]*world|vast world|seamless world/, "open world"],
  [
    /\brhythm(?:\s+game|\s+action)?\b|\bmusic\s+game\b|\bvocaloid\b|\btracklist\b|\bchoreograph/,
    "rhythm",
  ],
  [/\bexplor(?:ation|e|ing)\b/, "exploration"],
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
  [/\bvisual novel\b|\bstory rich\b|\bnarrative\b/, "visual novel"],
  [/\bsouls-?like\b|\bchallenging combat\b|\bparry\b/, "parry combat"],
  [/\bhorror\b|\bsurvival horror\b/, "horror"],
  [/\bspace\b|\bgalaxy\b|\bplanet|\bsci[\s-]*fi\b/, "sci-fi"],
  [/action[\s-]*(?:rpg|role[\s-]*playing)|real-time combat/, "action rpg"],
  [/\banime\b|\bcel[\s-]*shad|\bjrpg\b/, "anime"],
  [/\bfantasy\b|\bmytholog|\bmagical kingdom/, "fantasy"],
];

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

export function extractMechanicsFromText(
  title: string,
  summary: string | null | undefined
): string[] {
  const haystack = `${title} ${summary ?? ""}`.toLowerCase();
  const out: string[] = [];
  for (const [rx, label] of MECHANIC_PATTERNS) {
    if (rx.test(haystack)) out.push(label);
    if (out.length >= 10) break;
  }
  return out;
}

export function normalizeGenreAlias(rawGenre: string): string {
  const norm = normalizeText(rawGenre);
  if (norm === "role playing" || norm === "role playing rpg") return "rpg";
  return norm;
}

const NON_GAMEPLAY_KEYWORDS = new Set([
  "singleplayer",
  "single player",
  "steam achievements",
  "steam cloud",
  "steam trading cards",
  "full controller support",
  "partial controller support",
  "captions available",
  "stats",
  "includes level editor",
]);

export function collectWeightedTags(game: GameRecord): Map<string, number> {
  const weights = new Map<string, number>();
  const add = (
    list: string[],
    w: number,
    prefix: string,
    normalizer: (raw: string) => string = normalizeText
  ) => {
    for (const raw of list) {
      const normalized = normalizer(raw);
      if (!normalized || NON_GAMEPLAY_KEYWORDS.has(normalized)) continue;
      const k = `${prefix}:${normalized}`;
      weights.set(k, Math.max(weights.get(k) ?? 0, w));
    }
  };
  const implicitMechanics = extractMechanicsFromText(
    game.title,
    `${game.oneLineHook ?? ""} ${game.summary ?? ""}`
  );
  const mergedMechanics = Array.from(
    new Set([...game.mechanicsTags, ...implicitMechanics])
  );
  add(mergedMechanics, 1.5, "m");
  add(game.themes, 1.25, "t");
  add(game.genres, 1.0, "g", normalizeGenreAlias);
  add(game.perspectives, 0.9, "p");
  add(game.keywords, 0.75, "k", normalizeGenreAlias);
  return weights;
}

export function buildIdfMap(catalog: GameRecord[]): Map<string, number> {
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

export function toTfIdfVector(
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

export function cosineSimilarityMaps(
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
