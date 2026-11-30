import type {
  CuratedPick,
  DiscoverFilters,
  DiscoverResponse,
  RankedGame,
} from "../types";

export function buildCaveatFromFacts(item: RankedGame): string {
  const g = item.game;
  const notes: string[] = [];

  if (g.isCloudVersion) notes.push("Cloud streaming required (no offline play)");
  if (g.isDelisted) notes.push("Delisted digitally (physical cartridge only)");
  if (!g.regionsAvailable.includes("US") && g.regionsAvailable.includes("JP")) {
    notes.push(
      g.supportsEnglish
        ? "JP eShop exclusive (English supported)"
        : "JP eShop exclusive (no English)"
    );
  }
  if (g.switchPerfTier === "compromised") {
    notes.push("Compromised Switch 1 framerate");
  } else if (g.switchPerfTier === "stable_30") {
    notes.push("Locked 30fps on Switch 1");
  }
  if (g.hltbMainH && g.hltbMainH >= 55) {
    notes.push(`Long commitment (~${Math.round(g.hltbMainH)}h main)`);
  }
  if (g.postLaunchRedemption && g.postLaunchNote) {
    notes.push(g.postLaunchNote.slice(0, 80));
  }
  if (notes.length === 0) {
    if (g.hasDemo) {
      notes.push("Free eShop demo available");
    } else if (g.hasSwitch2Upgrade) {
      notes.push("Switch 2 upgrade available");
    }
  }
  return notes.slice(0, 2).join(" | ").slice(0, 140);
}

export function getModeHighlight(filters: DiscoverFilters): string {
  switch (filters.mode) {
    case "top_rated":
      return "Critically acclaimed standout";
    case "new_releases":
      return "Recent Switch release";
    case "on_sale":
      return "Standout eShop deal";
    case "hidden_gems":
      return "Under-the-radar standout";
    case "short_picks":
      return "Compact story standout";
    case "coop_party":
      return "Co-op & multiplayer pick";
    case "free_demos":
      return "Free demo available";
    case "physical_editions":
      return "Physical edition pick";
    case "switch2_picks":
      return "Switch 2 standout";
    case "import_exclusives":
      return "Notable regional import";
    default:
      return "Editorial highlight";
  }
}

export function toCuratedPick(
  item: RankedGame,
  shelfName: string,
  modeHighlight: string
): CuratedPick {
  const pulled =
    item.scores.matchedPulledBy.length > 0
      ? `Pairs with ${item.scores.matchedPulledBy[0]}`
      : item.scores.matchedTags.length > 0
        ? `Recommended for ${item.scores.matchedTags.slice(0, 2).join(" & ")} appeal`
        : `${modeHighlight} (${Math.round(item.game.effectiveQualityScore)} rating)`;
  const rawDesc = (item.game.oneLineHook || item.game.summary || "")
    .replace(/\s+/g, " ")
    .trim();
  const summary =
    rawDesc ||
    `${Math.round(item.game.effectiveQualityScore) >= 82 ? "Acclaimed" : "Distinctive"} ${
      item.game.genres.slice(0, 2).join(" & ") || "Switch"
    } experience.`;

  return {
    game: item.game,
    scores: item.scores,
    shelf: shelfName,
    pulledBy: pulled,
    fitSummary: summary.slice(0, 175),
    caveat: buildCaveatFromFacts(item),
  };
}

export const MAX_SHELF_PICKS = 40;

/**
 * Scales per-shelf carousel size up to 40 games on rich catalog results while reserving
 * at least ~25% of smaller filtered result sets for the paginated grid below.
 */
export function getTargetShelfSize(rankedCount: number): number {
  if (rankedCount >= MAX_SHELF_PICKS * 4) return MAX_SHELF_PICKS;
  return Math.max(1, Math.min(MAX_SHELF_PICKS, Math.floor(rankedCount / 4)));
}

export function buildFallbackShelves(
  ranked: RankedGame[],
  filters: DiscoverFilters
): DiscoverResponse["shelves"] {
  const usedIds = new Set<number>();
  const targetPerShelf = getTargetShelfSize(ranked.length);
  const modeHighlight = getModeHighlight(filters);
  const pickItem = (item: RankedGame, shelfName: string) => {
    usedIds.add(item.game.id);
    return toCuratedPick(item, shelfName, modeHighlight);
  };

  const shelves: DiscoverResponse["shelves"] = [];

  const primary = ranked.slice(0, targetPerShelf);
  if (primary.length > 0) {
    shelves.push({
      name: "Best Match For Your Profile",
      subtitle: "Highest combined quality, taste alignment, and verified craft",
      picks: primary.map((p) => pickItem(p, "Best Match For Your Profile")),
    });
  }

  const gemCandidates = ranked
    .filter((r) => !usedIds.has(r.game.id) && r.game.hiddenGemScore >= 0.25)
    .sort((a, b) => b.game.hiddenGemScore - a.game.hiddenGemScore)
    .slice(0, targetPerShelf);

  if (gemCandidates.length > 0) {
    shelves.push({
      name: "Overlooked Gems",
      subtitle: "High critical/craft quality relative to mainstream mindshare",
      picks: gemCandidates.map((p) => pickItem(p, "Overlooked Gems")),
    });
  }

  const dealOrImport = ranked
    .filter((r) => !usedIds.has(r.game.id))
    .slice(0, targetPerShelf);

  if (dealOrImport.length > 0) {
    shelves.push({
      name: "Strong Alternatives & Value",
      subtitle: "Diverse picks balancing demo availability, playtime, and USD price",
      picks: dealOrImport.map((p) =>
        pickItem(p, "Strong Alternatives & Value")
      ),
    });
  }

  return shelves;
}
