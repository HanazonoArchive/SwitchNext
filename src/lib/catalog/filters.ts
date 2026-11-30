import { scoreGameQuery } from "../searchMatch";
import { isEnglishTag } from "../tags";
import type { DiscoverFilters, GameRecord, LibraryEntry } from "../types";

export function normalizeBaseTitleKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[™®©]/g, "")
    .replace(
      /\b(nintendo switch 2 edition|definitive edition|platinum edition|deluxe edition|complete edition|final cut|digital deluxe)\b/gi,
      ""
    )
    .replace(/(デジタルデラックスエディション|ダウンロード版デジタル豪華版)/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function candidatePriority(g: GameRecord): number {
  let score = g.effectiveQualityScore;
  if (g.editionType === "base") score += 25;
  if (g.supportsEnglish) score += 20;
  if (!g.isDelisted) score += 15;
  if (g.regionsAvailable.includes("US") || g.regionsAvailable.includes("EU")) {
    score += 10;
  }
  return score;
}

export function deduplicateGames(
  records: GameRecord[],
  baseTitleKeys?: Map<number, string>
): GameRecord[] {
  const dedupedMap = new Map<string, GameRecord>();
  const titleKeyToKey = new Map<string, string>();
  for (const g of records) {
    const titleKey = baseTitleKeys?.get(g.id) ?? normalizeBaseTitleKey(g.title);
    const existingKey =
      (dedupedMap.has(g.canonicalGameId) ? g.canonicalGameId : null) ??
      (titleKey ? titleKeyToKey.get(titleKey) ?? null : null);

    if (!existingKey) {
      dedupedMap.set(g.canonicalGameId, g);
      if (titleKey) titleKeyToKey.set(titleKey, g.canonicalGameId);
    } else {
      const prev = dedupedMap.get(existingKey)!;
      if (candidatePriority(g) > candidatePriority(prev)) {
        dedupedMap.set(existingKey, g);
      }
    }
  }
  return Array.from(dedupedMap.values());
}

export function isStandaloneDlc(g: GameRecord): boolean {
  if (g.editionType === "dlc") return true;
  return /(シーズンパス|追加パック|追加コンテンツ|エキスパンション|expansion pass|season pass|upgrade pack)/i.test(
    g.title
  );
}

export function extractAvailableGenres(catalog: GameRecord[]): string[] {
  const genreSet = new Set<string>();
  for (const item of catalog) {
    for (const rawGenre of item.genres) {
      const clean = rawGenre.trim();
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
  }
  return Array.from(genreSet).sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: "base" })
  );
}

export function applyDeterministicFilters(
  catalog: GameRecord[],
  library: LibraryEntry[],
  filters: DiscoverFilters,
  directSearchQuery?: string,
  baseTitleKeys?: Map<number, string>
): {
  eligible: GameRecord[];
  libraryGamesMap: Map<number, GameRecord>;
  queryScores: Map<number, number>;
} {
  const getTitleKey = (g: GameRecord) =>
    baseTitleKeys?.get(g.id) ?? normalizeBaseTitleKey(g.title);

  const excludedCanonicals = new Set(library.map((e) => e.canonicalGameId));
  const excludedGameIds = new Set(library.map((e) => e.gameId));
  const excludedTitleKeys = new Set(
    library.map((e) => normalizeBaseTitleKey(e.title)).filter(Boolean)
  );
  const byId = new Map(catalog.map((g) => [g.id, g]));
  const byCanonical = new Map(catalog.map((g) => [g.canonicalGameId, g]));
  const byTitleKey = new Map(catalog.map((g) => [getTitleKey(g), g]));
  const libraryGamesMap = new Map<number, GameRecord>();
  const queryScores = new Map<number, number>();
  const activeQuery = (directSearchQuery ?? "").trim();

  for (const entry of library) {
    const found =
      byId.get(entry.gameId) ??
      byCanonical.get(entry.canonicalGameId) ??
      byTitleKey.get(normalizeBaseTitleKey(entry.title));
    if (found) libraryGamesMap.set(entry.gameId, found);
  }

  const filtered = catalog.filter((g) => {
    if (isStandaloneDlc(g)) return false;

    const qScore = activeQuery ? scoreGameQuery(g, activeQuery) : 0;
    if (activeQuery && qScore <= 0) return false;
    if (activeQuery) queryScores.set(g.id, qScore);

    const baseKey = getTitleKey(g);
    const inLibrary =
      excludedGameIds.has(g.id) ||
      excludedCanonicals.has(g.canonicalGameId) ||
      Boolean(baseKey && excludedTitleKeys.has(baseKey));

    if (inLibrary && !(activeQuery && qScore >= 84)) return false;
    if (
      filters.consoleTarget === "switch1" &&
      filters.mode !== "switch2_picks" &&
      g.targetConsole === "switch2"
    ) {
      return false;
    }

    if (
      filters.hideSlop &&
      (g.craftLegitimacyScore < 35 || g.isDiscountSpam || g.cloneRiskScore >= 0.72)
    ) {
      return false;
    }

    if (
      filters.originFilter === "modern_and_remasters" &&
      g.releaseOrigin === "retro_reissue"
    ) {
      return false;
    }
    if (
      filters.originFilter === "originals_only" &&
      g.releaseOrigin !== "modern_original"
    ) {
      return false;
    }
    if (
      filters.originFilter === "remasters_only" &&
      g.releaseOrigin !== "modern_port_or_remaster"
    ) {
      return false;
    }
    if (
      filters.originFilter === "retro_only" &&
      g.releaseOrigin !== "retro_reissue"
    ) {
      return false;
    }

    if (filters.scaleFilter === "aaa_only" && g.productionTier !== "aaa") {
      return false;
    }
    if (filters.scaleFilter === "aa_only" && g.productionTier !== "aa") {
      return false;
    }
    if (
      filters.scaleFilter === "aaa_aa" &&
      g.productionTier !== "aaa" &&
      g.productionTier !== "aa"
    ) {
      return false;
    }
    if (
      filters.scaleFilter === "indie_gems" &&
      g.productionTier !== "indie_craft"
    ) {
      return false;
    }

    if (filters.regionFilter === "JP_EXCLUSIVE") {
      const isJpOnly =
        g.regionsAvailable.includes("JP") &&
        !g.regionsAvailable.includes("US") &&
        !g.regionsAvailable.includes("EU");
      if (!isJpOnly) return false;
    } else if (filters.regionFilter === "US_EU") {
      if (
        !g.regionsAvailable.includes("US") &&
        !g.regionsAvailable.includes("EU")
      ) {
        return false;
      }
    } else if (
      filters.regionFilter !== "ALL" &&
      !g.regionsAvailable.includes(filters.regionFilter)
    ) {
      return false;
    }

    if (filters.requireEnglish && !g.supportsEnglish) return false;

    if (filters.formatFilter === "physical" && !g.hasPhysical) return false;
    if (filters.formatFilter === "physical_only" && !g.physicalOnly) return false;
    if (filters.formatFilter === "digital" && (g.physicalOnly || g.isDelisted)) {
      return false;
    }
    if (filters.formatFilter === "nso" && !g.includedInNso) return false;
    if (filters.formatFilter === "delisted" && !g.isDelisted) return false;

    if (filters.requireDemo && !g.hasDemo) return false;
    if (filters.hideCloud && g.isCloudVersion) return false;

    if (filters.onSaleOnly && (g.bestDiscountPct <= 0 || g.isDiscountSpam)) {
      return false;
    }

    if (filters.maxPriceUsd != null) {
      const effPrice = g.lowestSaleUsdEquiv ?? g.lowestPriceUsdEquiv;
      if (effPrice != null && effPrice > filters.maxPriceUsd) return false;
    }

    if (
      filters.maxHours != null &&
      g.hltbMainH != null &&
      g.hltbMainH > filters.maxHours
    ) {
      return false;
    }

    if (
      filters.minScore != null &&
      g.effectiveQualityScore < filters.minScore
    ) {
      return false;
    }

    const selectedGenres = (
      filters.genres && filters.genres.length > 0
        ? filters.genres
        : filters.genre
          ? [filters.genre]
          : []
    ).map((gn) => gn.toLowerCase());

    if (selectedGenres.length > 0) {
      const matchesAnyGenre = selectedGenres.some((targetGenre) => {
        const matchesRpgAlias =
          (targetGenre === "rpg" || targetGenre === "role-playing") &&
          g.genres.some((gn) => {
            const gl = gn.toLowerCase();
            return gl === "rpg" || gl.includes("role-playing");
          });
        const matchesDirect = g.genres.some(
          (gn) =>
            gn.toLowerCase() === targetGenre ||
            gn.toLowerCase().includes(targetGenre)
        );
        return matchesRpgAlias || matchesDirect;
      });
      if (!matchesAnyGenre) return false;
    }

    if (filters.coopOnly || filters.mode === "coop_party") {
      const hasCoop = g.gameModes.some((m) =>
        /co-op|co-operative|multiplayer/i.test(m)
      );
      if (!hasCoop) return false;
    }

    if (filters.mode === "free_demos" && !g.hasDemo) return false;
    if (filters.mode === "physical_editions" && !g.hasPhysical) return false;
    if (filters.mode === "top_rated" && g.effectiveQualityScore < 80) {
      return false;
    }
    if (
      filters.mode === "on_sale" &&
      (g.bestDiscountPct <= 0 || g.isDiscountSpam)
    ) {
      return false;
    }
    if (
      filters.mode === "short_picks" &&
      g.hltbMainH != null &&
      g.hltbMainH > 20
    ) {
      return false;
    }
    if (filters.mode === "import_exclusives") {
      const isJpOnly =
        g.regionsAvailable.includes("JP") &&
        !g.regionsAvailable.includes("US") &&
        !g.regionsAvailable.includes("EU");
      if (!isJpOnly) return false;
    }
    if (filters.mode === "new_releases") {
      const releaseYr = g.switchReleaseYear ?? g.firstReleaseYear ?? 0;
      if (releaseYr < 2024) return false;
    }
    if (
      filters.mode === "switch2_picks" &&
      g.targetConsole !== "switch2" &&
      g.targetConsole !== "both" &&
      !g.hasSwitch2Upgrade
    ) {
      return false;
    }

    return true;
  });

  return {
    eligible: deduplicateGames(filtered, baseTitleKeys),
    libraryGamesMap,
    queryScores,
  };
}
