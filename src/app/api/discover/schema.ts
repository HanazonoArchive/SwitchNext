import { z } from "zod";
import { sanitizeTextInput } from "@/lib/security/inputSanitizer";

const SAFE_TAG_REGEX = /^[\p{L}\p{N}&+/' .-]+$/u;
const SAFE_CANONICAL_ID_REGEX = /^[\p{L}\p{N}:_./ -]+$/u;

const CleanPromptSchema = z
  .string()
  .max(240)
  .transform((val) => sanitizeTextInput(val, 240));

const CleanGenreSchema = z
  .string()
  .max(60)
  .transform((val) => sanitizeTextInput(val, 60))
  .refine((val) => val.length >= 1 && SAFE_TAG_REGEX.test(val), {
    message: "Invalid genre format",
  });

const CleanVibeSchema = z
  .string()
  .max(40)
  .transform((val) => sanitizeTextInput(val, 40))
  .refine((val) => val.length >= 1 && SAFE_TAG_REGEX.test(val), {
    message: "Invalid preference tag",
  });

const CleanCanonicalIdSchema = z
  .string()
  .max(120)
  .transform((val) => sanitizeTextInput(val, 120))
  .refine((val) => val.length >= 1 && SAFE_CANONICAL_ID_REGEX.test(val), {
    message: "Invalid canonical game identifier",
  });

const CleanTitleSchema = z
  .string()
  .max(200)
  .transform((val) => sanitizeTextInput(val, 200))
  .refine((val) => val.length >= 1, {
    message: "Game title must not be empty",
  });

export const DiscoverRequestSchema = z
  .object({
    filters: z
      .object({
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
        prompt: CleanPromptSchema.optional().default(""),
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
        maxPriceUsd: z.number().positive().max(10000).nullable().default(null),
        maxHours: z.number().positive().max(10000).nullable().default(null),
        minScore: z.number().min(0).max(100).nullable().default(null),
        genre: CleanGenreSchema.nullable().default(null),
        genres: z.array(CleanGenreSchema).max(20).optional().default([]),
        coopOnly: z.boolean().default(false),
        starterVibes: z.array(CleanVibeSchema).max(8).optional().default([]),
        modelTier: z
          .enum(["deepseek-flash", "deepseek-v4-pro"])
          .default("deepseek-flash"),
      })
      .strict(),
    library: z
      .array(
        z
          .object({
            gameId: z.number().int().positive().max(10_000_000),
            canonicalGameId: CleanCanonicalIdSchema,
            title: CleanTitleSchema,
            status: z.enum(["loved", "owned", "disliked"]),
          })
          .strict()
      )
      .max(300)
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
    page: z.number().int().min(1).max(1000).optional().default(1),
    pageSize: z.number().int().min(1).max(100).optional().default(48),
    includeShelves: z.boolean().optional().default(true),
  })
  .strict();
