import { formatJpListingCaveat } from "../jpImport";
import { isEffectivelyDelisted } from "../pricing";
import { isUnratedGame } from "../ratingStyle";
import type {
  CuratedPick,
  DiscoverFilters,
  DiscoverResponse,
  LibraryEntry,
  RankedGame,
} from "../types";

export function buildCaveatFromFacts(item: RankedGame): string {
  const g = item.game;
  const notes: string[] = [];

  if (g.isCloudVersion) notes.push("Cloud streaming required (no offline play)");
  if (isEffectivelyDelisted(g)) notes.push("Delisted digitally (physical cartridge only)");
  const jpCaveat = formatJpListingCaveat(g);
  if (jpCaveat) {
    notes.push(jpCaveat);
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
  const isUnrated = isUnratedGame(item.game);
  const pulled =
    item.scores.matchedPulledBy.length > 0
      ? `Pairs with ${item.scores.matchedPulledBy[0]}`
      : item.scores.matchedTags.length > 0
        ? `Recommended for ${item.scores.matchedTags.slice(0, 2).join(" & ")} appeal`
        : isUnrated
          ? `${modeHighlight} (Unrated)`
          : `${modeHighlight} (${Math.round(item.game.effectiveQualityScore)} rating)`;
  const rawDesc = (item.game.oneLineHook || item.game.summary || "")
    .replace(/\s+/g, " ")
    .trim();
  const summary =
    rawDesc ||
    `${!isUnrated && Math.round(item.game.effectiveQualityScore) >= 82 ? "Acclaimed" : "Distinctive"} ${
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
export const MIN_PERSONALIZED_TASTE_MATCH = 15;
export const MIN_PERSONALIZED_SHELF_ITEMS = 2;

/**
 * Scales per-shelf carousel size up to 40 games on rich catalog results while reserving
 * at least ~25% of smaller filtered result sets for the paginated grid below.
 */
export function getTargetShelfSize(rankedCount: number): number {
  if (rankedCount >= MAX_SHELF_PICKS * 4) return MAX_SHELF_PICKS;
  return Math.max(1, Math.min(MAX_SHELF_PICKS, Math.floor(rankedCount / 4)));
}

function formatTagHeading(rawTag: string): string {
  return rawTag
    .trim()
    .split(/\s+/)
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ""))
    .join(" ");
}

function findDominantAnchor(
  ranked: RankedGame[],
  library: LibraryEntry[]
): { title: string; kind: "loved" | "owned" } | null {
  const loved = library.filter((e) => e.status === "loved");
  const owned = library.filter((e) => e.status === "owned");
  const pool = loved.length > 0 ? loved : owned;
  if (pool.length === 0) return null;
  const kind: "loved" | "owned" = loved.length > 0 ? "loved" : "owned";

  const counts = new Map<string, number>();
  for (const item of ranked.slice(0, 30)) {
    const anchor = item.scores.matchedPulledBy[0];
    if (anchor) counts.set(anchor, (counts.get(anchor) ?? 0) + 1);
  }

  let bestTitle: string | null = null;
  let bestCount = 0;
  for (const [title, count] of counts.entries()) {
    if (count > bestCount) {
      bestTitle = title;
      bestCount = count;
    }
  }
  const fallbackTitle = pool[pool.length - 1]?.title;
  const finalTitle = bestTitle ?? fallbackTitle;
  return finalTitle ? { title: finalTitle, kind } : null;
}

const IGNORED_SHELF_TAGS = new Set([
  "steam achievements",
  "steam cloud",
  "steam trading cards",
  "full controller support",
  "partial controller support",
  "singleplayer",
  "single player",
]);

function findTopRecurringMatchedTag(
  ranked: RankedGame[],
  activeVibes: string[]
): string | null {
  const vibeSet = new Set(activeVibes.map((v) => v.toLowerCase()));
  const counts = new Map<string, number>();
  for (const item of ranked.slice(0, 35)) {
    for (const tag of item.scores.matchedTags) {
      const lower = tag.trim().toLowerCase();
      if (!lower || vibeSet.has(lower) || IGNORED_SHELF_TAGS.has(lower)) continue;
      counts.set(lower, (counts.get(lower) ?? 0) + 1);
    }
  }

  let bestTag: string | null = null;
  let bestCount = 0;
  for (const [tag, count] of counts.entries()) {
    if (count > bestCount) {
      bestTag = tag;
      bestCount = count;
    }
  }
  return bestTag;
}

export interface ShelfHeadings {
  primary: { name: string; subtitle: string };
  gems: { name: string; subtitle: string };
  alternatives: { name: string; subtitle: string };
}

export function buildShelfHeadings(
  ranked: RankedGame[],
  filters: DiscoverFilters,
  library: LibraryEntry[] = []
): ShelfHeadings {
  const anchor = findDominantAnchor(ranked, library);
  const activeVibes = (filters.starterVibes ?? [])
    .map((v) => v.trim())
    .filter(Boolean);
  const hasTasteIntent = Boolean(anchor) || activeVibes.length > 0;
  const targetPerShelf = getTargetShelfSize(ranked.length);
  const minRequiredPersonalized = Math.min(
    targetPerShelf,
    MIN_PERSONALIZED_SHELF_ITEMS
  );
  const personalizedPool = hasTasteIntent
    ? ranked.filter((r) => r.scores.tasteMatch >= MIN_PERSONALIZED_TASTE_MATCH)
    : [];
  const isPersonalized =
    hasTasteIntent &&
    personalizedPool.length >= Math.max(1, minRequiredPersonalized);
  const formattedVibes = activeVibes.slice(0, 2).map(formatTagHeading).join(" & ");
  const topMatchedTag = isPersonalized
    ? findTopRecurringMatchedTag(personalizedPool, activeVibes)
    : null;

  const primary =
    isPersonalized && anchor
      ? {
          name:
            anchor.kind === "loved"
              ? `Because You Loved ${anchor.title}`
              : `Matches From Your Library: ${anchor.title}`,
          subtitle:
            activeVibes.length > 0
              ? `Tuned to ${anchor.title} and your ${formattedVibes} mood`
              : anchor.kind === "loved"
                ? "Games sharing mechanics, pacing, and DNA with your favorites"
                : "Games sharing genres and mechanics with what you already play",
        }
      : isPersonalized && activeVibes.length > 0
        ? {
            name: `Matched to Your Mood: ${formattedVibes}`,
            subtitle:
              "Ranked Switch recommendations calibrated to your active vibe filters",
          }
        : {
            name: "Top Picks Across Switch",
            subtitle: "Highest-scoring verified standouts matching your current setup",
          };

  const gems = isPersonalized
    ? {
        name: topMatchedTag
          ? `Beyond the Obvious: ${formatTagHeading(topMatchedTag)}`
          : "Under-the-Radar Taste Matches",
        subtitle: "Overlooked titles sharing traits with your active taste profile",
      }
    : {
        name: "Hidden Gems Worth Discovering",
        subtitle: "Critically strong titles often missed on mainstream lists",
      };

  const alternatives = isPersonalized
    ? {
        name: "More Matches & Value Picks",
        subtitle:
          "Additional personalized picks balancing demos, playtime, and USD price",
      }
    : {
        name: "Strong Alternatives & Value",
        subtitle:
          "Diverse picks balancing demo availability, playtime, and USD price",
      };

  return { primary, gems, alternatives };
}

export function buildFallbackShelves(
  ranked: RankedGame[],
  filters: DiscoverFilters,
  library: LibraryEntry[] = []
): DiscoverResponse["shelves"] {
  const usedIds = new Set<number>();
  const targetPerShelf = getTargetShelfSize(ranked.length);
  const modeHighlight = getModeHighlight(filters);
  const headings = buildShelfHeadings(ranked, filters, library);
  const hasPersonalizedPrimary =
    headings.primary.name !== "Top Picks Across Switch";

  const pickItem = (item: RankedGame, shelfName: string) => {
    usedIds.add(item.game.id);
    return toCuratedPick(item, shelfName, modeHighlight);
  };

  const shelves: DiscoverResponse["shelves"] = [];

  const primaryPool = hasPersonalizedPrimary
    ? ranked.filter((r) => r.scores.tasteMatch >= MIN_PERSONALIZED_TASTE_MATCH)
    : ranked;
  const primary = primaryPool.slice(0, targetPerShelf);
  if (primary.length > 0) {
    shelves.push({
      name: headings.primary.name,
      subtitle: headings.primary.subtitle,
      picks: primary.map((p) => pickItem(p, headings.primary.name)),
    });
  }

  const gemCandidates = ranked
    .filter(
      (r) =>
        !usedIds.has(r.game.id) &&
        r.game.hiddenGemScore >= 0.25 &&
        (!hasPersonalizedPrimary ||
          r.scores.tasteMatch >= MIN_PERSONALIZED_TASTE_MATCH)
    )
    .sort((a, b) => b.game.hiddenGemScore - a.game.hiddenGemScore)
    .slice(0, targetPerShelf);

  if (gemCandidates.length > 0) {
    shelves.push({
      name: headings.gems.name,
      subtitle: headings.gems.subtitle,
      picks: gemCandidates.map((p) => pickItem(p, headings.gems.name)),
    });
  }

  const dealOrImport = ranked
    .filter((r) => !usedIds.has(r.game.id))
    .slice(0, targetPerShelf);

  if (dealOrImport.length > 0) {
    const altIncludesNonMatches =
      hasPersonalizedPrimary &&
      dealOrImport.some((r) => r.scores.tasteMatch < MIN_PERSONALIZED_TASTE_MATCH);
    const altTitle = altIncludesNonMatches
      ? "Strong Alternatives & Value"
      : headings.alternatives.name;
    const altSubtitle = altIncludesNonMatches
      ? "Additional notable picks outside your direct taste match threshold"
      : headings.alternatives.subtitle;
    shelves.push({
      name: altTitle,
      subtitle: altSubtitle,
      picks: dealOrImport.map((p) => pickItem(p, altTitle)),
    });
  }

  return shelves;
}
