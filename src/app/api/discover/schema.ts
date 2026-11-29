import { z } from "zod";

export const DiscoverRequestSchema = z.object({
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
