import { z } from "zod";

export const QueryOverridesSchema = z.object({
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
