import { jaroWinkler, normalizeText } from "./scoring";
import type { GameRecord } from "./types";

export const ACRONYM_ALIASES: Record<string, string[]> = {
  botw: ["breath of the wild"],
  totk: ["tears of the kingdom"],
  nms: ["no man s sky", "no mans sky"],
  acnh: ["animal crossing new horizons"],
  mk8: ["mario kart 8"],
  mk8d: ["mario kart 8 deluxe"],
  ssbu: ["super smash bros ultimate"],
  smg: ["super mario galaxy"],
  smo: ["super mario odyssey"],
  sm3dw: ["super mario 3d world"],
  xc1: ["xenoblade chronicles"],
  xc2: ["xenoblade chronicles 2"],
  xc3: ["xenoblade chronicles 3"],
  xcx: ["xenoblade chronicles x"],
  fe3h: ["fire emblem three houses"],
  p5r: ["persona 5 royal"],
  p5s: ["persona 5 strikers"],
  p4g: ["persona 4 golden"],
  p3p: ["persona 3 portable"],
  smtv: ["shin megami tensei v"],
  diva: ["project diva"],
  mhw: ["monster hunter wilds", "monster hunter world"],
  mhr: ["monster hunter rise"],
  mhgu: ["monster hunter generations ultimate"],
  dkctf: ["donkey kong country tropical freeze"],
  hk: ["hollow knight"],
  zaza: ["pokemon legends z a", "pokemon legends za"],
  plza: ["pokemon legends z a", "pokemon legends za"],
  pla: ["pokemon legends arceus"],
  sv: ["pokemon scarlet", "pokemon violet"],
  swsh: ["pokemon sword", "pokemon shield"],
};

export const SEARCH_NOISE_WORDS = new Set([
  "the",
  "a",
  "an",
  "of",
  "and",
  "for",
  "in",
  "to",
  "with",
  "on",
  "switch",
  "nintendo",
  "edition",
  "game",
  "games",
]);

const ADVISORY_PROMPT_REGEX =
  /\b(like|similar to|alternatives? to|instead of|besides|other than|except|i\s+(?:just\s+)?want(?:\s+to\s+play)?|looking\s+for|recommend(?:\s+me)?|suggest(?:\s+me)?|what\s+should\s+i\s+play|no\s+(?:zelda|mario|nintendo|pokemon|xenoblade|turn[- ]?based|roguelike|gacha)|not\s+(?:zelda|mario|nintendo|pokemon|xenoblade)|under\s+\$?\d+\s*(?:h|hr|hrs|hours|\$|usd|dollars|bucks)?|below\s+\$?\d+|hidden gems?)\b/i;

const TITLE_ARTICLES = new Set(["the", "a", "an", "of", "and", "in", "to", "for", "on", "at"]);

function extractAcronyms(rawTitle: string): string[] {
  const results = new Set<string>();
  const segments = [rawTitle];
  const colonIdx = rawTitle.indexOf(":");
  if (colonIdx > 0 && colonIdx < rawTitle.length - 1) {
    segments.push(rawTitle.slice(colonIdx + 1));
  }
  const dashIdx = rawTitle.search(/\s+[–—-]\s+/);
  if (dashIdx > 0) {
    segments.push(rawTitle.slice(0, dashIdx));
  }

  for (const seg of segments) {
    const words = normalizeText(seg)
      .split(" ")
      .filter((w) => w.length > 0 && w !== "tm" && w !== "r");
    if (words.length < 2) continue;

    // All word initials (keeping short digits like "8" in MK8D)
    const fullInitials = words
      .map((w) => (/^\d+$/.test(w) ? w : w[0]))
      .join("");
    if (fullInitials.length >= 2) results.add(fullInitials);

    // Content-word initials (skipping small articles like "the", "of")
    const contentWords = words.filter((w) => !TITLE_ARTICLES.has(w));
    if (contentWords.length >= 2) {
      const contentInitials = contentWords
        .map((w) => (/^\d+$/.test(w) ? w : w[0]))
        .join("");
      if (contentInitials.length >= 2) results.add(contentInitials);
    }
  }

  return Array.from(results);
}

function collectGameIdentifiers(game: GameRecord): string[] {
  const ids = new Set<string>();
  ids.add(String(game.id));
  if (game.igdbId != null) ids.add(String(game.igdbId));
  if (game.canonicalGameId) ids.add(game.canonicalGameId.toLowerCase());
  if (game.slug) ids.add(game.slug.toLowerCase());

  for (const offer of game.offers) {
    if (offer.nsuid) ids.add(offer.nsuid.toLowerCase());
    if (offer.productCode) ids.add(offer.productCode.toLowerCase());
    if (offer.eshopUrl) {
      const euIdMatch = offer.eshopUrl.match(/-(\d{6,})(?:\.html)?(?:[?#]|$)/);
      if (euIdMatch?.[1]) ids.add(euIdMatch[1]);
    }
  }
  return Array.from(ids);
}

export function isAdvisoryPrompt(prompt: string): boolean {
  const trimmed = prompt.trim();
  if (!trimmed) return false;
  if (/^like\s+a\s+dragon\b/i.test(trimmed)) return false;
  return ADVISORY_PROMPT_REGEX.test(trimmed);
}

/**
 * Scores how strongly a GameRecord matches a user query across:
 * - Game IDs (DB id, NSUID, product code, application ID, EU fs_id, IGDB id)
 * - Acronyms / initialisms (BOTW, TOTK, NMS, MK8D, Project DIVA -> etc.)
 * - Exact / prefix / space-collapsed title & alternative names ("musedash" -> "Muse Dash")
 * - Order-independent keywords across title, publisher, genres, themes, mechanics, tags & summary
 * Returns 0 when not a match, or up to 100 for exact ID/title hits.
 */
export function scoreGameQuery(game: GameRecord, rawQuery: string): number {
  const trimmed = rawQuery.trim();
  if (!trimmed) return 0;

  const lowerTrimmed = trimmed.toLowerCase();
  const compactQ = lowerTrimmed.replace(/[^a-z0-9]/g, "");
  const normQ = normalizeText(trimmed);

  // 1. Direct ID matching (numeric DB/IGDB ID, NSUID, Product Code, Application ID, EU fs_id)
  if (compactQ.length >= 1) {
    const ids = collectGameIdentifiers(game);
    for (const id of ids) {
      const compactId = id.replace(/[^a-z0-9]/g, "");
      if (id === lowerTrimmed || compactId === compactQ) {
        return 100;
      }
      if (compactQ.length >= 5 && compactId.includes(compactQ)) {
        return 95;
      }
    }
  }

  // 2. Known acronym expansion or exact title acronym match (e.g. BOTW, TOTK, NMS)
  const normTitle = normalizeText(game.title);
  const altNorms = game.alternativeNames.map(normalizeText).filter(Boolean);
  const allTitlesNorm = [normTitle, ...altNorms];

  if (normQ && allTitlesNorm.some((t) => t === normQ)) {
    return 100;
  }

  if (compactQ.length >= 2 && /^[a-z0-9]+$/.test(compactQ)) {
    const aliasExpansions = ACRONYM_ALIASES[compactQ];
    if (
      aliasExpansions &&
      allTitlesNorm.some((t) => aliasExpansions.some((exp) => t.includes(exp)))
    ) {
      return 96;
    }

    const titleAcronyms = [
      ...extractAcronyms(game.title),
      ...game.alternativeNames.flatMap(extractAcronyms),
    ];
    if (titleAcronyms.includes(compactQ)) {
      return 94;
    }

    // Concatenated title without spaces ("musedash" -> "Muse Dash", "projectdiva")
    for (const t of allTitlesNorm) {
      const compactTitle = t.replace(/\s+/g, "");
      if (compactTitle === compactQ) return 96;
      if (compactQ.length >= 4 && compactTitle.includes(compactQ)) {
        return 86;
      }
    }

    if (
      compactQ.length >= 3 &&
      titleAcronyms.some((acr) => acr.startsWith(compactQ))
    ) {
      return 84;
    }
  }

  if (!normQ) return 0;

  // 3. Exact phrase in title / prefix match
  if (allTitlesNorm.some((t) => t.startsWith(normQ))) {
    return 92;
  }
  if (allTitlesNorm.some((t) => t.includes(normQ))) {
    return 86;
  }

  // 4. Tokenized multi-keyword search (order-independent) across title, tags, genres, publisher & summary
  const rawTokens = normQ.split(" ").filter(Boolean);
  const meaningfulTokens = rawTokens.filter(
    (t) => !SEARCH_NOISE_WORDS.has(t) && (t.length >= 2 || /^\d+$/.test(t))
  );
  const queryTokens = meaningfulTokens.length > 0 ? meaningfulTokens : rawTokens;
  if (queryTokens.length === 0) return 0;

  const titleJoined = allTitlesNorm.join(" ");
  const titleWords = titleJoined.split(" ").filter(Boolean);
  const tagWordsRaw = [
    ...game.genres,
    ...game.themes,
    ...game.mechanicsTags,
    ...game.keywords,
    ...game.gameModes,
    ...game.perspectives,
    game.franchiseName ?? "",
  ]
    .map(normalizeText)
    .filter(Boolean);
  const tagJoined = tagWordsRaw.join(" ");
  const tagWords = tagJoined.split(" ").filter(Boolean);
  const pubNorm = normalizeText(game.publisherName ?? "");
  const summaryNorm = normalizeText(
    `${game.oneLineHook ?? ""} ${game.summary ?? ""}`
  );
  const summaryWords = summaryNorm.split(" ").filter(Boolean);
  const titleAcronyms = [
    ...extractAcronyms(game.title),
    ...game.alternativeNames.flatMap(extractAcronyms),
  ];

  let scoreSum = 0;
  let titleHits = 0;
  let tagHits = 0;

  for (const tok of queryTokens) {
    const expansions = ACRONYM_ALIASES[tok];
    if (
      (expansions &&
        allTitlesNorm.some((t) => expansions.some((e) => t.includes(e)))) ||
      (tok.length >= 2 && titleAcronyms.includes(tok))
    ) {
      scoreSum += 1.0;
      titleHits++;
      continue;
    }

    if (
      titleJoined.includes(tok) ||
      (tok.length >= 6 && titleWords.some((w) => jaroWinkler(w, tok) >= 0.92))
    ) {
      scoreSum += 1.0;
      titleHits++;
      continue;
    }

    if (
      tagJoined.includes(tok) ||
      (tok.length >= 6 && tagWords.some((w) => jaroWinkler(w, tok) >= 0.92))
    ) {
      scoreSum += 0.8;
      tagHits++;
      continue;
    }

    if (pubNorm && pubNorm.includes(tok)) {
      scoreSum += 0.7;
      continue;
    }

    if (
      summaryNorm &&
      (summaryNorm.includes(tok) ||
        (tok.length >= 6 && summaryWords.some((w) => jaroWinkler(w, tok) >= 0.92)))
    ) {
      scoreSum += 0.55;
      continue;
    }

    // All meaningful keywords must match at least one field
    return 0;
  }

  const avgFieldScore = scoreSum / queryTokens.length;
  const titleRatio = titleHits / queryTokens.length;
  const tagRatio = tagHits / queryTokens.length;
  return Number(
    Math.min(82, 42 + avgFieldScore * 24 + titleRatio * 12 + tagRatio * 6).toFixed(1)
  );
}
