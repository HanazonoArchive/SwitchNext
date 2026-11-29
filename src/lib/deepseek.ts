import OpenAI from "openai";
import { z } from "zod";
import type {
  CuratedPick,
  DiscoverFilters,
  DiscoverResponse,
  LibraryEntry,
  RankedGame,
} from "./types";

const QueryOverridesSchema = z.object({
  maxHours: z.number().positive().nullable().optional(),
  maxPriceUsd: z.number().positive().nullable().optional(),
  requireEnglish: z.boolean().nullable().optional(),
  excludeSameFranchise: z.boolean().nullable().optional(),
  boostHiddenGems: z.boolean().nullable().optional(),
  desiredTags: z.array(z.string()).max(8).optional(),
  avoidTags: z.array(z.string()).max(8).optional(),
  searchKeywords: z.string().nullable().optional(),
});

export type QueryOverrides = z.infer<typeof QueryOverridesSchema>;

const SelectorOutputSchema = z.object({
  best_ids: z.array(z.number().int()).max(10).default([]),
  gem_ids: z.array(z.number().int()).max(10).default([]),
});

function extractJsonObject(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const first = cleaned.indexOf("{");
  const last = cleaned.lastIndexOf("}");
  if (first >= 0 && last > first) {
    return cleaned.slice(first, last + 1);
  }
  return cleaned;
}

const SELECTOR_SYSTEM_PROMPT =
  'Select standout Nintendo Switch game IDs from candidates for the top two shelves. Return strict JSON: {"best_ids":[id,...],"gem_ids":[id,...]} with 6-8 best IDs and 5-8 gem IDs, no duplicates.';

interface SelectorClientConfig {
  client: OpenAI;
  model: string;
  isReasoningModel: boolean;
}

function getSelectorClientConfig(): SelectorClientConfig | null {
  if (process.env.SELECTOR_LLM_DISABLED === "true") return null;

  const customBase = process.env.SELECTOR_LLM_BASE_URL?.trim();
  const customKey = process.env.SELECTOR_LLM_API_KEY?.trim();
  const deepseekKey = process.env.DEEPSEEK_API_KEY?.trim();

  if (customBase) {
    const model = process.env.SELECTOR_LLM_MODEL?.trim() || "qwen2.5:3b";
    return {
      client: new OpenAI({
        apiKey: customKey || "local-llm",
        baseURL: customBase,
      }),
      model,
      isReasoningModel: model.includes("flash") || model.includes("reasoner"),
    };
  }

  if (deepseekKey) {
    const model = process.env.SELECTOR_LLM_MODEL?.trim() || "deepseek-chat";
    return {
      client: new OpenAI({
        apiKey: deepseekKey,
        baseURL: "https://api.deepseek.com",
      }),
      model,
      isReasoningModel: model.includes("flash") || model.includes("reasoner"),
    };
  }

  return null;
}

export function fallbackPlanQuery(prompt: string): QueryOverrides {
  const lower = prompt.toLowerCase();
  const overrides: QueryOverrides = { desiredTags: [], avoidTags: [] };

  const hoursMatch = lower.match(
    /(?:under|below|<|less than|max)\s*(\d+)\s*(?:h|hr|hrs|hours)/
  );
  if (hoursMatch) overrides.maxHours = Number(hoursMatch[1]);

  const priceMatch = lower.match(
    /(?:under|below|<|less than|max)\s*\$(\d+(?:\.\d+)?)/
  );
  if (priceMatch) overrides.maxPriceUsd = Number(priceMatch[1]);

  if (/\benglish\b/.test(lower)) {
    overrides.requireEnglish = true;
  }

  if (
    /\b(not|no|besides|other than|beyond|except)\s+(zelda|mario|nintendo|pokemon|xenoblade)\b/.test(
      lower
    )
  ) {
    overrides.excludeSameFranchise = true;
  }

  if (/(hidden gem|underrated|overlooked|lesser known|niche)/.test(lower)) {
    overrides.boostHiddenGems = true;
  }

  const tagMap: Array<[RegExp, string]> = [
    [/open[\s-]*world/, "open world"],
    [/explor/, "exploration"],
    [/cozy|chill|relax|camper|van/, "cozy"],
    [/farm/, "farming"],
    [/rhythm|music/, "music"],
    [/metroidvania/, "metroidvania"],
    [/roguelike|roguelite/, "roguelike"],
    [/survival/, "survival"],
    [/craft/, "crafting"],
    [/turn[\s-]*based/, "turn-based"],
    [/tactical|strategy/, "tactics"],
    [/action/, "action"],
    [/platformer/, "platformer"],
    [/story|narrative/, "narrative"],
    [/pixel/, "pixel art"],
  ];

  for (const [rx, label] of tagMap) {
    if (!rx.test(lower)) continue;
    const avoidRx = new RegExp(`(?:no|not|avoid|without|hate)\\s+${rx.source}`);
    if (avoidRx.test(lower)) {
      overrides.avoidTags?.push(label);
    } else {
      overrides.desiredTags?.push(label);
    }
  }

  return QueryOverridesSchema.parse(overrides);
}

/**
 * Parses natural-language constraints locally using deterministic rules (0 tokens).
 */
export async function planQueryWithDeepSeek(prompt: string): Promise<{
  overrides: QueryOverrides;
  usedAi: boolean;
}> {
  const trimmed = prompt.trim();
  if (!trimmed) return { overrides: {}, usedAi: false };
  return { overrides: fallbackPlanQuery(trimmed), usedAi: false };
}

function buildCaveatFromFacts(item: RankedGame): string {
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

function toCuratedPick(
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

function getModeHighlight(filters: DiscoverFilters): string {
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

export function buildFallbackShelves(
  ranked: RankedGame[],
  filters: DiscoverFilters
): DiscoverResponse["shelves"] {
  const usedIds = new Set<number>();
  const modeHighlight = getModeHighlight(filters);
  const pickItem = (item: RankedGame, shelfName: string) => {
    usedIds.add(item.game.id);
    return toCuratedPick(item, shelfName, modeHighlight);
  };

  const shelves: DiscoverResponse["shelves"] = [];

  const primary = ranked.slice(0, 8);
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
    .slice(0, 8);

  if (gemCandidates.length > 0) {
    shelves.push({
      name: "Overlooked Gems",
      subtitle: "High critical/craft quality relative to mainstream mindshare",
      picks: gemCandidates.map((p) => pickItem(p, "Overlooked Gems")),
    });
  }

  const dealOrImport = ranked
    .filter((r) => !usedIds.has(r.game.id))
    .slice(0, 8);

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

/**
 * Lightweight ID-only selector: sends compact candidate tuples (top 20) to the configured
 * small LLM and expects strictly {"best_ids":[...],"gem_ids":[...]} (~95% fewer tokens).
 * Falls back cleanly to deterministic math shelves when disabled or unavailable.
 */
export async function curateWithDeepSeek(params: {
  ranked: RankedGame[];
  library: LibraryEntry[];
  filters: DiscoverFilters;
  coldStart: boolean;
}): Promise<{
  shelves: DiscoverResponse["shelves"];
  usedDeepSeek: boolean;
  modelUsed: string;
  promptTokensApprox: number;
}> {
  const { ranked, library, filters, coldStart } = params;
  const selector = getSelectorClientConfig();
  const topCandidates = ranked.slice(0, 20);

  if (!selector || topCandidates.length === 0) {
    return {
      shelves: buildFallbackShelves(ranked, filters),
      usedDeepSeek: false,
      modelUsed: "deterministic-math-only",
      promptTokensApprox: 0,
    };
  }

  const compactCandidates = topCandidates.map((r) => [
    r.game.id,
    r.game.title.slice(0, 38),
    Math.round(r.game.effectiveQualityScore),
    Math.round(r.scores.tasteMatch),
    r.game.genres.slice(0, 2).join("/"),
  ]);

  const lovedTitles = library
    .filter((l) => l.status === "loved")
    .slice(0, 8)
    .map((l) => l.title.slice(0, 32));

  const userPayload = {
    mode: filters.mode,
    cold_start: coldStart,
    loved: lovedTitles,
    q: filters.prompt?.slice(0, 120) || undefined,
    c: compactCandidates,
  };
  const payloadStr = JSON.stringify(userPayload);
  const approxTokens = Math.ceil((SELECTOR_SYSTEM_PROMPT.length + payloadStr.length) / 3.8);
  const byId = new Map(ranked.map((r) => [r.game.id, r]));
  const modeHighlight = getModeHighlight(filters);

  try {
    const completion = await selector.client.chat.completions.create(
      {
        model: selector.model,
        ...(selector.isReasoningModel ? { reasoning_effort: "low" as const } : {}),
        response_format: { type: "json_object" },
        max_tokens: selector.isReasoningModel ? 800 : 220,
        temperature: 0.1,
        messages: [
          { role: "system", content: SELECTOR_SYSTEM_PROMPT },
          { role: "user", content: payloadStr },
        ],
      },
      { timeout: 10000 }
    );

    const raw = completion.choices[0]?.message?.content;
    if (!raw) throw new Error("Empty response from selector model");

    const parsed = SelectorOutputSchema.safeParse(
      JSON.parse(extractJsonObject(raw))
    );
    if (!parsed.success) throw new Error("Invalid ID selection payload");

    const seenIds = new Set<number>();
    const mapIds = (ids: number[], shelfName: string): CuratedPick[] => {
      const picks: CuratedPick[] = [];
      for (const id of ids) {
        if (seenIds.has(id)) continue;
        const found = byId.get(id);
        if (!found) continue;
        seenIds.add(id);
        picks.push(toCuratedPick(found, shelfName, modeHighlight));
      }
      return picks;
    };

    const bestPicks = mapIds(parsed.data.best_ids, "Best Match For Your Profile");
    const gemPicks = mapIds(parsed.data.gem_ids, "Overlooked Gems");
    const shelves: DiscoverResponse["shelves"] = [];

    if (bestPicks.length > 0) {
      shelves.push({
        name: "Best Match For Your Profile",
        subtitle: "Selected for quality, taste alignment, and verified craft",
        picks: bestPicks,
      });
    }
    if (gemPicks.length > 0) {
      shelves.push({
        name: "Overlooked Gems",
        subtitle: "Acclaimed titles with strong craft relative to mindshare",
        picks: gemPicks,
      });
    }

    const valueRemaining = ranked
      .filter((r) => !seenIds.has(r.game.id))
      .slice(0, 8)
      .map((r) => toCuratedPick(r, "Strong Alternatives & Value", modeHighlight));

    if (valueRemaining.length > 0) {
      shelves.push({
        name: "Strong Alternatives & Value",
        subtitle: "Diverse picks balancing demo availability, playtime, and USD price",
        picks: valueRemaining,
      });
    }

    if (bestPicks.length === 0 && gemPicks.length === 0) {
      throw new Error("Selector returned no valid candidate IDs");
    }

    return {
      shelves,
      usedDeepSeek: true,
      modelUsed: selector.model,
      promptTokensApprox: completion.usage?.prompt_tokens ?? approxTokens,
    };
  } catch (err) {
    console.warn("[Selector] Falling back to deterministic math shelves:", err);
    return {
      shelves: buildFallbackShelves(ranked, filters),
      usedDeepSeek: false,
      modelUsed: "deterministic-math-only",
      promptTokensApprox: 0,
    };
  }
}
