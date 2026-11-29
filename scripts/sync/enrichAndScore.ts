import OpenAI from "openai";
import { z } from "zod";
import {
  extractMechanicsFromText,
  normalizeText,
} from "../../src/lib/scoring";
import { sanitizeEnglishTags } from "../../src/lib/tags";
import type {
  GameRecord,
  SlopRisk,
  SwitchPerfTier,
} from "../../src/lib/types";
import {
  buildPublisherLegitimacyMap,
  classifyEditionType,
  classifyReleaseOrigin,
  computeBayesianAndEffectiveQuality,
  computeCraftLegitimacyScore,
  computeHiddenGemScores,
  deriveCanonicalGameId,
  detectCloneRisk,
  detectDiscountSpam,
  inferProductionTier,
} from "./antiSlop";
import type { NormalizedEshopItem } from "./sources/eshop";
import type { IgdbGameRaw, IgdbTimeToBeat } from "./sources/igdb";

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

export interface MergedGameCandidate {
  slug: string;
  canonicalGameId: string;
  editionType: ReturnType<typeof classifyEditionType>;
  title: string;
  normalizedTitle: string;
  alternativeNames: string[];
  applicationId: string | null;
  productCodeCore: string | null;
  igdbId: number | null;
  wikidataQid: string | null;
  wikipediaTitle: string | null;
  wikipediaUrl: string | null;
  igdbUrl: string | null;
  coverUrl: string | null;
  summary: string | null;

  targetConsole: "switch1" | "switch2" | "both";
  hasSwitch2Upgrade: boolean;
  ns2CompatibilityCode: number | null;
  firstReleaseYear: number | null;
  switchReleaseYear: number | null;
  regionsAvailable: Array<"US" | "EU" | "JP">;
  isDelisted: boolean;
  hasPhysical: boolean;
  physicalOnly: boolean;
  supportedLanguages: string[];
  supportsEnglish: boolean;
  hasDemo: boolean;
  isCloudVersion: boolean;
  includedInNso: boolean;

  lowestPriceUsdEquiv: number | null;
  lowestSaleUsdEquiv: number | null;
  bestDiscountPct: number;

  criticScore: number | null;
  criticCount: number;
  userScore: number | null;
  userCount: number;
  hltbMainH: number | null;
  hltbCompH: number | null;
  wikiPageviews30d: number;
  eshopPopularityRank: number | null;
  reportedSalesMillions: number | null;

  publisherName: string | null;
  genres: string[];
  themes: string[];
  keywords: string[];
  gameModes: string[];
  perspectives: string[];
  similarIgdbIds: number[];
  franchiseId: number | null;
  franchiseName: string | null;

  mechanicsTags: string[];
  difficultyTier: number | null;
  handHoldingLevel: number | null;
  switchPerfTier: SwitchPerfTier;
  postLaunchRedemption: boolean;
  postLaunchNote: string | null;
  slopRisk: SlopRisk;
  oneLineHook: string | null;
  enrichedAt?: Date | null;

  offers: GameRecord["offers"];
}

export function mergeRawSources(params: {
  igdbGames: IgdbGameRaw[];
  timeToBeats: Map<number, IgdbTimeToBeat>;
  eshopItems: NormalizedEshopItem[];
  wikiIndex: Map<
    string,
    { qid: string; enSlug: string | null; jaTitle: string | null; hasPhysical: boolean }
  >;
}): MergedGameCandidate[] {
  const byKey = new Map<string, MergedGameCandidate>();
  const slugCounts = new Map<string, number>();

  const makeUniqueSlug = (base: string) => {
    const clean =
      normalizeText(base)
        .replace(/\s+/g, "-")
        .slice(0, 72) || "switch-title";
    const count = slugCounts.get(clean) ?? 0;
    slugCounts.set(clean, count + 1);
    return count === 0 ? clean : `${clean}-${count}`;
  };

  // 1. Seed master spine from IGDB if available
  for (const ig of params.igdbGames) {
    const norm = normalizeText(ig.name);
    if (!norm) continue;
    const ttb = params.timeToBeats.get(ig.id);
    const firstYear = ig.first_release_date
      ? new Date(ig.first_release_date * 1000).getUTCFullYear()
      : null;
    const switchYears = (ig.release_dates ?? [])
      .filter((r) => r.platform === 130 && typeof r.y === "number")
      .map((r) => r.y as number);
    const switchYear = switchYears.length > 0 ? Math.min(...switchYears) : firstYear;
    const wiki = params.wikiIndex.get(norm);

    const record: MergedGameCandidate = {
      slug: ig.slug || makeUniqueSlug(ig.name),
      canonicalGameId: deriveCanonicalGameId({ title: ig.name, igdbId: ig.id }),
      editionType: classifyEditionType(ig.name),
      title: ig.name,
      normalizedTitle: norm,
      alternativeNames: (ig.alternative_names ?? []).map((a) => a.name),
      applicationId: null,
      productCodeCore: null,
      igdbId: ig.id,
      wikidataQid: wiki?.qid ?? null,
      wikipediaTitle: wiki?.enSlug ?? null,
      wikipediaUrl: wiki?.enSlug
        ? `https://en.wikipedia.org/wiki/${encodeURIComponent(wiki.enSlug)}`
        : null,
      igdbUrl: `https://www.igdb.com/games/${ig.slug}`,
      coverUrl: ig.cover?.image_id
        ? `https://images.igdb.com/igdb/image/upload/t_cover_big/${ig.cover.image_id}.jpg`
        : null,
      summary: ig.summary ?? null,
      targetConsole: "switch1",
      hasSwitch2Upgrade: false,
      ns2CompatibilityCode: null,
      firstReleaseYear: firstYear,
      switchReleaseYear: switchYear,
      regionsAvailable: [],
      isDelisted: false,
      hasPhysical: wiki?.hasPhysical ?? false,
      physicalOnly: false,
      supportedLanguages: [],
      supportsEnglish: true,
      hasDemo: false,
      isCloudVersion: ig.name.toLowerCase().includes("cloud version"),
      includedInNso: false,
      lowestPriceUsdEquiv: null,
      lowestSaleUsdEquiv: null,
      bestDiscountPct: 0,
      criticScore: ig.aggregated_rating ? Number(ig.aggregated_rating.toFixed(1)) : null,
      criticCount: ig.aggregated_rating_count ?? 0,
      userScore: ig.rating ? Number(ig.rating.toFixed(1)) : null,
      userCount: ig.rating_count ?? 0,
      hltbMainH: ttb?.normally
        ? Number((ttb.normally / 3600).toFixed(1))
        : ttb?.hastily
          ? Number((ttb.hastily / 3600).toFixed(1))
          : null,
      hltbCompH: ttb?.completely ? Number((ttb.completely / 3600).toFixed(1)) : null,
      wikiPageviews30d: 0,
      eshopPopularityRank: null,
      reportedSalesMillions: null,
      publisherName: null,
      genres: sanitizeEnglishTags((ig.genres ?? []).map((x) => x.name)),
      themes: sanitizeEnglishTags((ig.themes ?? []).map((x) => x.name)),
      keywords: sanitizeEnglishTags(
        (ig.keywords ?? []).slice(0, 14).map((x) => x.name)
      ),
      gameModes: sanitizeEnglishTags((ig.game_modes ?? []).map((x) => x.name)),
      perspectives: sanitizeEnglishTags(
        (ig.player_perspectives ?? []).map((x) => x.name)
      ),
      similarIgdbIds: (ig.similar_games ?? []).slice(0, 12),
      franchiseId: ig.franchises?.[0]?.id ?? null,
      franchiseName: ig.franchises?.[0]?.name ?? null,
      mechanicsTags: [],
      difficultyTier: null,
      handHoldingLevel: null,
      switchPerfTier: ig.name.toLowerCase().includes("cloud version")
        ? "cloud"
        : "unknown",
      postLaunchRedemption: false,
      postLaunchNote: null,
      slopRisk: "none",
      oneLineHook: ig.summary ? ig.summary.split(".")[0]?.slice(0, 120) : null,
      offers: [],
    };
    byKey.set(norm, record);
  }

  // Secondary lookups by normalized alternative names & product codes
  const byAltName = new Map<string, MergedGameCandidate>();
  const byCodeCore = new Map<string, MergedGameCandidate>();
  for (const rec of byKey.values()) {
    for (const alt of rec.alternativeNames) {
      const n = normalizeText(alt);
      if (n) byAltName.set(n, rec);
    }
  }

  // Also index Japanese wiki titles to English titles
  const jaToEnTitle = new Map<string, string>();
  for (const [enLabel, w] of params.wikiIndex.entries()) {
    if (w.jaTitle) {
      jaToEnTitle.set(normalizeText(w.jaTitle), enLabel);
    }
  }

  // 2. Attach US / EU / JP eShop offers or create standalone records
  for (const item of params.eshopItems) {
    const normTitle = normalizeText(item.masterTitle || item.title);
    if (!normTitle) continue;

    const mappedEn = jaToEnTitle.get(normTitle);
    let target =
      (item.productCodeCore ? byCodeCore.get(item.productCodeCore) : undefined) ??
      byKey.get(normTitle) ??
      byAltName.get(normTitle) ??
      (mappedEn ? byKey.get(mappedEn) : undefined);

    if (!target) {
      const wiki = params.wikiIndex.get(mappedEn ?? normTitle);
      target = {
        slug: makeUniqueSlug(item.masterTitle || item.title),
        canonicalGameId: deriveCanonicalGameId({
          title: item.masterTitle || item.title,
          applicationId: item.applicationId,
          productCodeCore: item.productCodeCore,
        }),
        editionType: classifyEditionType(item.title, item.isDlc),
        title: item.masterTitle || item.title,
        normalizedTitle: normTitle,
        alternativeNames: item.title !== item.masterTitle ? [item.title] : [],
        applicationId: item.applicationId,
        productCodeCore: item.productCodeCore,
        igdbId: null,
        wikidataQid: wiki?.qid ?? null,
        wikipediaTitle: wiki?.enSlug ?? null,
        wikipediaUrl: wiki?.enSlug
          ? `https://en.wikipedia.org/wiki/${encodeURIComponent(wiki.enSlug)}`
          : null,
        igdbUrl: null,
        coverUrl: item.coverUrl,
        summary: item.excerpt,
        targetConsole: item.isSwitch2 ? "switch2" : item.hasSwitch2Upgrade ? "both" : "switch1",
        hasSwitch2Upgrade: item.hasSwitch2Upgrade,
        ns2CompatibilityCode: item.ns2CompatibilityCode,
        firstReleaseYear: item.releaseYear,
        switchReleaseYear: item.releaseYear,
        regionsAvailable: [],
        isDelisted: item.isDelisted,
        hasPhysical: item.hasPhysical || Boolean(wiki?.hasPhysical),
        physicalOnly: item.hasPhysical && !item.digitalVersion,
        supportedLanguages: [],
        supportsEnglish: item.supportsEnglish,
        hasDemo: item.hasDemo,
        isCloudVersion: item.title.toLowerCase().includes("cloud version"),
        includedInNso: false,
        lowestPriceUsdEquiv: null,
        lowestSaleUsdEquiv: null,
        bestDiscountPct: 0,
        criticScore: null,
        criticCount: 0,
        userScore: null,
        userCount: 0,
        hltbMainH: null,
        hltbCompH: null,
        wikiPageviews30d: 0,
        eshopPopularityRank: item.popularityRank,
        reportedSalesMillions: null,
        publisherName: item.publisher,
        genres: item.genres,
        themes: [],
        keywords: [],
        gameModes: [],
        perspectives: [],
        similarIgdbIds: [],
        franchiseId: null,
        franchiseName: null,
        mechanicsTags: [],
        difficultyTier: null,
        handHoldingLevel: null,
        switchPerfTier: item.title.toLowerCase().includes("cloud version")
          ? "cloud"
          : "unknown",
        postLaunchRedemption: false,
        postLaunchNote: null,
        slopRisk: "none",
        oneLineHook: item.excerpt ? item.excerpt.slice(0, 120) : null,
        offers: [],
      };
      byKey.set(normTitle, target);
    }

    // Merge regional properties
    if (!target.regionsAvailable.includes(item.region)) {
      target.regionsAvailable.push(item.region);
    }
    if (item.applicationId && !target.applicationId) {
      target.applicationId = item.applicationId;
      target.canonicalGameId = deriveCanonicalGameId({
        title: target.title,
        applicationId: item.applicationId,
        productCodeCore: item.productCodeCore ?? target.productCodeCore,
        igdbId: target.igdbId,
      });
    }
    if (item.productCodeCore && !target.productCodeCore) {
      target.productCodeCore = item.productCodeCore;
      byCodeCore.set(item.productCodeCore, target);
    }
    if (
      item.coverUrl &&
      (!target.coverUrl ||
        ((target.coverUrl.endsWith("/boxart") ||
          target.coverUrl.includes("/11_square_images/")) &&
          !item.coverUrl.endsWith("/boxart") &&
          !item.coverUrl.includes("/11_square_images/")))
    ) {
      target.coverUrl = item.coverUrl;
    }
    if (!target.publisherName && item.publisher) target.publisherName = item.publisher;
    if (!target.summary && item.excerpt) target.summary = item.excerpt;
    if (item.hasDemo) target.hasDemo = true;
    if (item.hasPhysical) target.hasPhysical = true;
    if (item.hasSwitch2Upgrade || (item.isSwitch2 && target.targetConsole === "switch1")) {
      target.hasSwitch2Upgrade = true;
      if (target.targetConsole === "switch1") target.targetConsole = "both";
    }
    if (!item.isSwitch2 && target.targetConsole === "switch2") {
      target.targetConsole = "both";
      target.hasSwitch2Upgrade = true;
    }
    if (
      item.releaseYear &&
      item.releaseYear <= 2027 &&
      (!target.switchReleaseYear || target.switchReleaseYear > 2027)
    ) {
      target.switchReleaseYear = item.releaseYear;
    }
    if (target.mechanicsTags.length === 0) {
      const inferred = extractMechanicsFromText(
        target.title,
        `${target.oneLineHook ?? ""} ${target.summary ?? ""}`
      );
      if (inferred.length > 0) target.mechanicsTags = inferred;
    }
    if (item.ns2CompatibilityCode != null) {
      target.ns2CompatibilityCode = item.ns2CompatibilityCode;
    }
    if (item.popularityRank != null) {
      target.eshopPopularityRank =
        target.eshopPopularityRank == null
          ? item.popularityRank
          : Math.min(target.eshopPopularityRank, item.popularityRank);
    }
    if (item.genres.length > 0 && target.genres.length === 0) {
      target.genres = sanitizeEnglishTags(item.genres);
    }
    if (item.supportedLanguages.length > 0) {
      const langSet = new Set([...target.supportedLanguages, ...item.supportedLanguages]);
      target.supportedLanguages = Array.from(langSet);
    }
    target.supportsEnglish =
      target.supportsEnglish ||
      item.supportsEnglish ||
      target.regionsAvailable.includes("US") ||
      (target.regionsAvailable.includes("EU") &&
        (item.supportedLanguages.length === 0 || item.supportsEnglish));

    if (item.priceUsdEquiv != null) {
      if (item.salePrice != null && item.regularPrice != null && item.salePrice < item.regularPrice) {
        target.lowestSaleUsdEquiv =
          target.lowestSaleUsdEquiv == null
            ? item.priceUsdEquiv
            : Math.min(target.lowestSaleUsdEquiv, item.priceUsdEquiv);
      } else {
        target.lowestPriceUsdEquiv =
          target.lowestPriceUsdEquiv == null
            ? item.priceUsdEquiv
            : Math.min(target.lowestPriceUsdEquiv, item.priceUsdEquiv);
      }
    }
    target.bestDiscountPct = Math.max(target.bestDiscountPct, item.discountPct);

    const existingOfferIdx = target.offers.findIndex((o) => o.region === item.region);
    const offerPayload = {
      region: item.region,
      nsuid: item.nsuid,
      productCode: item.productCode,
      salesStatus: item.isDelisted ? "delisted" : "onsale",
      currency: item.currency,
      regularPrice: item.regularPrice,
      salePrice: item.salePrice,
      priceUsdEquiv: item.priceUsdEquiv,
      discountPct: item.discountPct,
      hasDemo: item.hasDemo,
      eshopUrl: item.eshopUrl,
    };
    if (existingOfferIdx >= 0) {
      target.offers[existingOfferIdx] = offerPayload;
    } else {
      target.offers.push(offerPayload);
    }
  }

  return Array.from(byKey.values());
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

  // Gate: skip games already enriched in DB and obvious deep-discount unreviewed slop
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

export function scoreMergedCandidates(candidates: MergedGameCandidate[]): {
  games: GameRecord[];
  publishers: ReturnType<typeof buildPublisherLegitimacyMap>;
} {
  // 1. Pre-compute discount spam & publisher Empirical Bayes stats
  const spamFlags = new Map<string, boolean>();
  for (const c of candidates) {
    spamFlags.set(
      c.slug,
      detectDiscountSpam({
        bestDiscountPct: c.bestDiscountPct,
        criticCount: c.criticCount,
        userCount: c.userCount,
        wikiPageviews30d: c.wikiPageviews30d,
      })
    );
  }

  const pubMap = buildPublisherLegitimacyMap(
    candidates.map((c) => ({
      publisherName: c.publisherName,
      criticCount: c.criticCount,
      wikiPageviews30d: c.wikiPageviews30d,
      eshopPopularityRank: c.eshopPopularityRank,
      isDiscountSpam: spamFlags.get(c.slug) ?? false,
    }))
  );

  // 2. Reference top titles for asymmetric fake clone detector
  const topRefs = [...candidates]
    .sort(
      (a, b) =>
        b.wikiPageviews30d +
        b.criticCount * 300 -
        (a.wikiPageviews30d + a.criticCount * 300)
    )
    .slice(0, 250)
    .map((c) => ({
      title: c.title,
      publisherName: c.publisherName,
      franchiseId: c.franchiseId,
    }));

  // 3. Compute Quality, Craft Legitimacy, Origin, Production Tier
  const prelim: GameRecord[] = candidates.map((c, index) => {
    const isDiscountSpam = spamFlags.get(c.slug) ?? false;
    const normPub = normalizeText(c.publisherName?.trim() || "Unknown Publisher") || "unknown";
    const pubStats = pubMap.get(normPub) ?? { legitimacyEb: 0.3, isSlopMill: false };

    const { bayesianScore, effectiveQualityScore } = computeBayesianAndEffectiveQuality({
      criticScore: c.criticScore,
      criticCount: c.criticCount,
      userScore: c.userScore,
      userCount: c.userCount,
      postLaunchRedemption: c.postLaunchRedemption,
    });

    const cloneCheck = detectCloneRisk(
      {
        title: c.title,
        publisherName: c.publisherName,
        franchiseId: c.franchiseId,
        criticCount: c.criticCount,
        wikiPageviews30d: c.wikiPageviews30d,
      },
      topRefs
    );

    const releaseOrigin = classifyReleaseOrigin({
      firstReleaseYear: c.firstReleaseYear,
      switchReleaseYear: c.switchReleaseYear,
      criticCount: c.criticCount,
      title: c.title,
      keywords: c.keywords,
    });

    const craftLegitimacyScore = computeCraftLegitimacyScore({
      criticCount: c.criticCount,
      userCount: c.userCount,
      wikiPageviews30d: c.wikiPageviews30d,
      eshopPopularityRank: c.eshopPopularityRank,
      hasPhysical: c.hasPhysical,
      publisherLegitimacyEb: pubStats.legitimacyEb,
      isSlopMill: pubStats.isSlopMill,
      effectiveQualityScore,
      isDiscountSpam,
      cloneRiskScore: cloneCheck.cloneRiskScore,
      slopRisk: c.slopRisk,
    });

    const productionTier = inferProductionTier({
      craftLegitimacyScore,
      releaseOrigin,
      criticCount: c.criticCount,
      wikiPageviews30d: c.wikiPageviews30d,
      publisherName: c.publisherName,
      genres: c.genres,
      reportedSalesMillions: c.reportedSalesMillions,
    });

    return {
      id: index + 1,
      canonicalGameId: c.canonicalGameId,
      editionType: c.editionType,
      slug: c.slug,
      title: c.title,
      normalizedTitle: c.normalizedTitle,
      alternativeNames: c.alternativeNames,
      igdbId: c.igdbId,
      wikidataQid: c.wikidataQid,
      wikipediaTitle: c.wikipediaTitle,
      wikipediaUrl: c.wikipediaUrl,
      igdbUrl: c.igdbUrl,
      coverUrl: c.coverUrl,
      summary: c.summary,
      targetConsole: c.targetConsole,
      hasSwitch2Upgrade: c.hasSwitch2Upgrade,
      ns2CompatibilityCode: c.ns2CompatibilityCode,
      firstReleaseYear: c.firstReleaseYear,
      switchReleaseYear: c.switchReleaseYear,
      regionsAvailable: c.regionsAvailable,
      isDelisted: c.isDelisted,
      hasPhysical: c.hasPhysical,
      physicalOnly: c.physicalOnly,
      supportedLanguages: c.supportedLanguages,
      supportsEnglish: c.supportsEnglish,
      hasDemo: c.hasDemo,
      isCloudVersion: c.isCloudVersion,
      includedInNso: c.includedInNso,
      lowestPriceUsdEquiv: c.lowestPriceUsdEquiv,
      lowestSaleUsdEquiv: c.lowestSaleUsdEquiv,
      bestDiscountPct: c.bestDiscountPct,
      criticScore: c.criticScore,
      criticCount: c.criticCount,
      userScore: c.userScore,
      userCount: c.userCount,
      bayesianScore,
      effectiveQualityScore,
      hltbMainH: c.hltbMainH,
      hltbCompH: c.hltbCompH,
      wikiPageviews30d: c.wikiPageviews30d,
      eshopPopularityRank: c.eshopPopularityRank,
      reportedSalesMillions: c.reportedSalesMillions,
      hiddenGemScore: 0,
      publisherName: c.publisherName,
      publisherLegitimacyEb: Number(pubStats.legitimacyEb.toFixed(3)),
      isSlopMill: pubStats.isSlopMill,
      productionTier,
      releaseOrigin,
      craftLegitimacyScore,
      isDiscountSpam,
      cloneRiskScore: cloneCheck.cloneRiskScore,
      cloneTargetTitle: cloneCheck.cloneTargetTitle,
      slopRisk: c.slopRisk,
      postLaunchRedemption: c.postLaunchRedemption,
      postLaunchNote: c.postLaunchNote,
      genres: c.genres,
      themes: c.themes,
      keywords: c.keywords,
      gameModes: c.gameModes,
      perspectives: c.perspectives,
      mechanicsTags: c.mechanicsTags,
      similarIgdbIds: c.similarIgdbIds,
      franchiseId: c.franchiseId,
      franchiseName: c.franchiseName,
      difficultyTier: c.difficultyTier,
      handHoldingLevel: c.handHoldingLevel,
      switchPerfTier: c.switchPerfTier,
      oneLineHook: c.oneLineHook,
      offers: c.offers,
    };
  });

  // 4. Hidden Gem z-scores across catalog
  const gemMap = computeHiddenGemScores(prelim);
  for (const g of prelim) {
    g.hiddenGemScore = gemMap.get(g.id) ?? 0;
  }

  return { games: prelim, publishers: pubMap };
}
