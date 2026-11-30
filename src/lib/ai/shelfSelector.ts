import OpenAI from "openai";
import { z } from "zod";
import type {
  CuratedPick,
  DiscoverFilters,
  DiscoverResponse,
  LibraryEntry,
  RankedGame,
} from "../types";
import {
  buildFallbackShelves,
  getModeHighlight,
  getTargetShelfSize,
  toCuratedPick,
} from "./fallbackShelves";

const SelectorOutputSchema = z.object({
  best_ids: z.array(z.number().int()).max(10).default([]),
  gem_ids: z.array(z.number().int()).max(10).default([]),
});

const SELECTOR_SYSTEM_PROMPT =
  'Select standout Nintendo Switch game IDs from candidates for the top two shelves. Return strict JSON: {"best_ids":[id,...],"gem_ids":[id,...]} with 6-8 best IDs and 5-8 gem IDs, no duplicates.';

interface SelectorClientConfig {
  client: OpenAI;
  model: string;
  isReasoningModel: boolean;
}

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

/**
 * Lightweight ID-only selector: sends compact candidate tuples (top 20) to the configured
 * small LLM and expects strictly {"best_ids":[...],"gem_ids":[...]}.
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
  const approxTokens = Math.ceil(
    (SELECTOR_SYSTEM_PROMPT.length + payloadStr.length) / 3.8
  );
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
      { timeout: 4500 }
    );

    const raw = completion.choices[0]?.message?.content;
    if (!raw) throw new Error("Empty response from selector model");

    const parsed = SelectorOutputSchema.safeParse(
      JSON.parse(extractJsonObject(raw))
    );
    if (!parsed.success) throw new Error("Invalid ID selection payload");

    const targetPerShelf = getTargetShelfSize(ranked.length);
    const seenIds = new Set<number>();
    const mapIds = (ids: number[], shelfName: string): CuratedPick[] => {
      const picks: CuratedPick[] = [];
      for (const id of ids) {
        if (seenIds.has(id) || picks.length >= targetPerShelf) continue;
        const found = byId.get(id);
        if (!found) continue;
        seenIds.add(id);
        picks.push(toCuratedPick(found, shelfName, modeHighlight));
      }
      return picks;
    };

    const fillToTarget = (
      picks: CuratedPick[],
      pool: RankedGame[],
      shelfName: string
    ) => {
      for (const item of pool) {
        if (picks.length >= targetPerShelf) break;
        if (seenIds.has(item.game.id)) continue;
        seenIds.add(item.game.id);
        picks.push(toCuratedPick(item, shelfName, modeHighlight));
      }
    };

    const bestPicks = mapIds(parsed.data.best_ids, "Best Match For Your Profile");
    fillToTarget(bestPicks, ranked, "Best Match For Your Profile");

    const gemPicks = mapIds(parsed.data.gem_ids, "Overlooked Gems");
    fillToTarget(
      gemPicks,
      [...ranked]
        .filter((r) => r.game.hiddenGemScore >= 0.25)
        .sort((a, b) => b.game.hiddenGemScore - a.game.hiddenGemScore),
      "Overlooked Gems"
    );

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
      .slice(0, targetPerShelf)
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
