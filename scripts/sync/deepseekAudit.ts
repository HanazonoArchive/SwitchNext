import OpenAI from "openai";
import { z } from "zod";
import type { MergedGameCandidate } from "./sourceMerger";

const BatchItemSchema = z.object({
  slug: z.string(),
  mechanics_tags: z
    .array(z.string())
    .nullable()
    .optional()
    .transform((arr) => (arr ?? []).slice(0, 6)),
  difficulty_tier: z
    .number()
    .nullable()
    .optional()
    .transform((n) =>
      n == null || !Number.isFinite(n)
        ? null
        : Math.max(1, Math.min(5, Math.round(n)))
    ),
  hand_holding_level: z
    .number()
    .nullable()
    .optional()
    .transform((n) =>
      n == null || !Number.isFinite(n)
        ? null
        : Math.max(1, Math.min(5, Math.round(n)))
    ),
  switch_perf_tier: z
    .enum(["solid_60", "stable_30", "compromised", "cloud", "unknown"])
    .catch("unknown"),
  post_launch_redemption: z
    .boolean()
    .nullable()
    .optional()
    .transform((v) => Boolean(v)),
  post_launch_note: z
    .string()
    .nullable()
    .optional()
    .transform((s) => (s ? s.trim().slice(0, 160) : null)),
  slop_risk: z.enum(["none", "suspicious", "high"]).catch("none"),
  reported_sales_millions: z
    .number()
    .nullable()
    .optional()
    .transform((n) => (n != null && Number.isFinite(n) ? n : null)),
  one_line_hook: z
    .string()
    .nullable()
    .optional()
    .transform((s) => (s ? s.trim().slice(0, 140) : null)),
});

const BatchEnrichSchema = z.object({
  items: z.array(z.unknown()),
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

export async function runDeepSeekBatchAudit(
  candidates: MergedGameCandidate[],
  maxBatches = 10
): Promise<void> {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) {
    console.log("[DeepSeek Batch] Skipped: DEEPSEEK_API_KEY not configured.");
    return;
  }

  const client = new OpenAI({
    apiKey,
    baseURL: "https://api.deepseek.com",
  });

  const eligible = candidates
    .filter((c) => {
      if (c.enrichedAt != null) return false;
      const hasFootprint =
        c.criticCount >= 2 ||
        c.wikiPageviews30d >= 200 ||
        (c.eshopPopularityRank != null && c.eshopPopularityRank <= 500) ||
        c.hasPhysical;
      return hasFootprint || c.bestDiscountPct < 75;
    })
    .slice(0, maxBatches * 8);

  if (eligible.length === 0) {
    console.log("[DeepSeek Batch] All eligible games already cached in DB; skipping API calls.");
    return;
  }

  const bySlug = new Map(eligible.map((g) => [g.slug, g]));
  const chunks: MergedGameCandidate[][] = [];
  for (let i = 0; i < eligible.length; i += 8) {
    chunks.push(eligible.slice(i, i + 8));
  }

  const processChunk = async (
    rawChunk: MergedGameCandidate[],
    chunkNumber: number
  ) => {
    const chunk = rawChunk.map((g) => ({
      slug: g.slug,
      title: g.title,
      publisher: g.publisherName,
      year: g.firstReleaseYear,
      switch_year: g.switchReleaseYear,
      critic: g.criticScore,
      critic_count: g.criticCount,
      genres: g.genres,
      summary: (g.summary ?? "").slice(0, 320),
    }));

    try {
      const res = await client.chat.completions.create({
        model: "deepseek-flash",
        reasoning_effort: "low",
        response_format: { type: "json_object" },
        max_tokens: 6000,
        messages: [
          {
            role: "system",
            content:
              'Normalize Nintendo Switch game facts into compact JSON {"items": [...]}. Keep one_line_hook under 110 chars and post_launch_note null unless notable updates occurred. Only cite reported_sales_millions if explicitly stated in summary, else null. Flag slop_risk="high" for AI asset flips/generic clones. Keys: slug, mechanics_tags (max 5), difficulty_tier (1-5), hand_holding_level (1-5), switch_perf_tier (solid_60|stable_30|compromised|cloud|unknown), post_launch_redemption, post_launch_note, slop_risk (none|suspicious|high), reported_sales_millions, one_line_hook.',
          },
          {
            role: "user",
            content: JSON.stringify({ games: chunk }),
          },
        ],
      });

      const choice = res.choices[0];
      const raw = choice?.message?.content;
      if (!raw) return;
      if (choice.finish_reason === "length") {
        console.warn(
          `[DeepSeek Batch] Skipping truncated chunk ${chunkNumber} (hit max_tokens).`
        );
        return;
      }

      const parsed = BatchEnrichSchema.safeParse(
        JSON.parse(extractJsonObject(raw))
      );
      if (!parsed.success) {
        console.warn(
          `[DeepSeek Batch] Schema mismatch in chunk ${chunkNumber}:`,
          parsed.error.issues[0]?.message ?? "invalid shape"
        );
        return;
      }

      for (const rawItem of parsed.data.items) {
        const itemParsed = BatchItemSchema.safeParse(rawItem);
        if (!itemParsed.success) continue;
        const item = itemParsed.data;
        const target = bySlug.get(item.slug);
        if (!target) continue;
        if (item.mechanics_tags.length > 0) {
          target.mechanicsTags = item.mechanics_tags;
        }
        if (item.difficulty_tier != null) {
          target.difficultyTier = item.difficulty_tier;
        }
        if (item.hand_holding_level != null) {
          target.handHoldingLevel = item.hand_holding_level;
        }
        target.switchPerfTier = item.switch_perf_tier;
        target.postLaunchRedemption = item.post_launch_redemption;
        target.postLaunchNote = item.post_launch_note;
        target.slopRisk = item.slop_risk;
        target.reportedSalesMillions = item.reported_sales_millions;
        if (item.one_line_hook) {
          target.oneLineHook = item.one_line_hook;
        }
        target.enrichedAt = new Date();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(
        `[DeepSeek Batch] Non-fatal chunk ${chunkNumber} warning: ${msg}`
      );
    }
  };

  for (let w = 0; w < chunks.length; w += 4) {
    const wave = chunks.slice(w, w + 4);
    await Promise.all(
      wave.map((chunk, offset) => processChunk(chunk, w + offset + 1))
    );
  }
}
