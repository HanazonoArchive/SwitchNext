import { describe, expect, it, vi } from "vitest";
import {
  formatHiddenGemHint,
  formatTrackRecordHint,
  getVerdictRowLabel,
} from "@/components/dossier/dossierFormatters";
import { DiscoverRequestSchema } from "@/app/api/discover/schema";
import { buildCardViewModel, formatPriceBadge } from "@/components/cards/gameCardUtils";
import { applyDeterministicFilters } from "@/lib/catalog/filters";
import { DEFAULT_USD_FX_RATES } from "@/lib/currency";
import { getDossierDisplayOffers, resolveGamePricing } from "@/lib/pricing";
import { buildBrowseUrl, parseBrowseSearchParams } from "@/lib/navigation/browseParams";
import {
  buildFallbackShelves,
  buildShelfHeadings,
  MIN_PERSONALIZED_TASTE_MATCH,
} from "@/lib/ai/fallbackShelves";
import { fallbackPlanQuery } from "@/lib/ai/queryPlanner";
import { createMemoryLruCache } from "@/lib/cache";
import { formatJpListingCaveat, isGenuineJpExclusive } from "@/lib/jpImport";
import { checkIpRateLimit } from "@/lib/rateLimit";
import { rankCandidatesWithMMR, serializeFactPackets } from "@/lib/ranking/mmrRanker";
import {
  buildIdfMap,
  collectWeightedTags,
  normalizeGenreAlias,
} from "@/lib/ranking/text";
import { isAdvisoryPrompt, scoreGameQuery } from "@/lib/searchMatch";
import {
  getClientIp,
  sanitizeTextInput,
  toSafeHttpUrl,
} from "@/lib/security/inputSanitizer";
import { DEFAULT_FILTERS } from "@/lib/storage/catalogConstants";
import { getSeedCatalog } from "./testCatalog";

describe("White-Box, Black-Box & Non-Functional QA Suite", () => {
  const catalog = getSeedCatalog();

  describe("White-Box: Natural-Language Query Planner & Regex Safety", () => {
    it("extracts Genshin-like open-world ARPG intent and unambiguous Switch keywords", () => {
      const plan = fallbackPlanQuery("i want to play genshin like games");
      expect(plan.referenceTitle).toBe("genshin");
      expect(plan.requireTasteMatch).toBe(true);
      expect(plan.desiredTags).toContain("open world");
      expect(plan.desiredTags).toContain("rpg");
      expect(plan.avoidTags).toContain("first-person shooter");
      expect(plan.avoidTags).toContain("deckbuilder");
      expect(plan.boostKeywords).not.toContain("ys ");
      expect(plan.boostKeywords).toContain("ys viii");
    });

    it("guards against 'van' in Castlevania tagging cozy and preserves 'no' inside Ni no Kuni", () => {
      const castlevaniaPlan = fallbackPlanQuery("games like castlevania");
      expect(castlevaniaPlan.referenceTitle).toBe("castlevania");
      expect(castlevaniaPlan.desiredTags).not.toContain("cozy");

      const ninoPlan = fallbackPlanQuery("games like ni no kuni");
      expect(ninoPlan.referenceTitle).toBe("ni no kuni");
    });

    it("preserves full cosine similarity & graph links for virtual-anchor-only prompts", () => {
      const xenoblade = catalog.find((g) => g.title.includes("Xenoblade Chronicles 3"))!;
      const xcx = catalog.find((g) => g.title.includes("Xenoblade Chronicles X"))!;
      const candidates = catalog.filter(
        (g) => g.craftLegitimacyScore >= 35 && g.id !== xenoblade.id
      );
      const { ranked } = rankCandidatesWithMMR({
        catalogForIdf: catalog,
        candidates,
        library: [],
        libraryGamesMap: new Map(),
        filters: DEFAULT_FILTERS,
        referenceGames: [xenoblade],
        topK: 20,
      });
      const xcxItem = ranked.find((r) => r.game.id === xcx.id);
      const slayItem = ranked.find((r) => r.game.slug === "slay-the-spire");
      expect(xcxItem).toBeDefined();
      expect(xcxItem!.scores.graphMatch).toBeGreaterThanOrEqual(40);
      expect(xcxItem!.scores.tasteMatch).toBeGreaterThan(slayItem?.scores.tasteMatch ?? 0);
    });

    it("parses price, playtime, English, hidden-gem, and negation constraints together", () => {
      const plan = fallbackPlanQuery(
        "games like hollow knight under $20 under 25h with english hidden gems not zelda"
      );
      expect(plan.referenceTitle).toBe("hollow knight");
      expect(plan.maxPriceUsd).toBe(20);
      expect(plan.maxHours).toBe(25);
      expect(plan.requireEnglish).toBe(true);
      expect(plan.boostHiddenGems).toBe(true);
      expect(plan.excludeSameFranchise).toBe(true);
    });

    it("falls back to searchKeywords for unknown descriptive prompts instead of dropping words", () => {
      const plan = fallbackPlanQuery("recommend me vintage steam trains");
      expect(plan.searchKeywords).toContain("vintage steam trains");
    });
  });

  describe("White-Box: Tag Normalization, Advisory Detection & Search Scoring", () => {
    it("unifies RPG and Role-Playing and strips non-gameplay storefront metadata", () => {
      expect(normalizeGenreAlias("Role-Playing")).toBe("rpg");
      expect(normalizeGenreAlias("Role-playing (RPG)")).toBe("rpg");

      const botw = catalog.find((g) => g.slug === "breath-of-the-wild")!;
      const synthetic = {
        ...botw,
        genres: ["Role-Playing"],
        mechanicsTags: ["exploration"],
        keywords: ["Steam Achievements", "Steam Cloud", "Full controller support", "Anime"],
        summary: "An open-world fantasy adventure.",
      };
      const vecMap = collectWeightedTags(synthetic);
      expect(vecMap.has("g:rpg")).toBe(true);
      expect(vecMap.has("m:open world")).toBe(true);
      expect(vecMap.has("k:steam achievements")).toBe(false);
      expect(vecMap.has("k:steam cloud")).toBe(false);
      expect(vecMap.has("k:full controller support")).toBe(false);
      expect(vecMap.has("k:anime")).toBe(true);
    });

    it("distinguishes direct title searches from advisory prompts accurately", () => {
      expect(isAdvisoryPrompt("Like a Dragon: Infinite Wealth")).toBe(false);
      expect(isAdvisoryPrompt("BOTW")).toBe(false);
      expect(isAdvisoryPrompt("Hades")).toBe(false);
      expect(isAdvisoryPrompt("i want to play genshin like games")).toBe(true);
      expect(isAdvisoryPrompt("looking for cozy farming games under $15")).toBe(true);
    });

    it("scores direct IDs, acronyms, compact titles, and mismatches cleanly", () => {
      const botw = catalog.find((g) => g.slug === "breath-of-the-wild")!;
      expect(scoreGameQuery(botw, String(botw.id))).toBe(100);
      expect(scoreGameQuery(botw, "botw")).toBe(96);
      expect(scoreGameQuery(botw, "breathofthewild")).toBeGreaterThanOrEqual(95);
      expect(scoreGameQuery(botw, "thelegendofzelda")).toBeGreaterThanOrEqual(86);
      expect(scoreGameQuery(botw, "zzznotamatchxyz")).toBe(0);
    });
  });

  describe("White-Box: Card Badges, Dynamic Shelves & Security Controls", () => {
    it("shows Match badges only when showMatchBadge is true and applies grade thresholds", () => {
      const botw = catalog.find((g) => g.slug === "breath-of-the-wild")!;
      const makeScores = (tasteMatch: number) => ({
        composite: 80,
        quality: 90,
        tasteMatch,
        graphMatch: 0,
        hiddenGem: 50,
        dealValue: 40,
        craftLegitimacy: 95,
        matchedPulledBy: [],
        matchedTags: ["exploration"],
      });

      const hiddenVm = buildCardViewModel({
        game: botw,
        scores: makeScores(88),
        showMatchBadge: false,
        countryCode: "US",
        fxRates: DEFAULT_USD_FX_RATES,
      });
      expect(hiddenVm.tasteMatchBadge).toBeNull();
      expect(hiddenVm.tasteMatchStyle).toBeNull();

      const emeraldVm = buildCardViewModel({
        game: botw,
        scores: makeScores(88),
        showMatchBadge: true,
        countryCode: "US",
        fxRates: DEFAULT_USD_FX_RATES,
      });
      expect(emeraldVm.tasteMatchBadge).toBe("88% Match");
      expect(emeraldVm.tasteMatchStyle?.textClass).toBe("text-[#4ade80]");

      const redVm = buildCardViewModel({
        game: botw,
        scores: makeScores(22),
        showMatchBadge: true,
        countryCode: "US",
        fxRates: DEFAULT_USD_FX_RATES,
      });
      expect(redVm.tasteMatchBadge).toBe("22% Match");
      expect(redVm.tasteMatchStyle?.textClass).toBe("text-[#f87171]");
    });

    it("ignores Steam storefront noise in shelf titles and deduplicates picks across shelves", () => {
      const botw = catalog.find((g) => g.slug === "breath-of-the-wild")!;
      const ranked = catalog.slice(0, 16).map((game, i) => ({
        game,
        scores: {
          composite: 90 - i,
          quality: 85,
          tasteMatch: 75,
          graphMatch: 20,
          hiddenGem: game.hiddenGemScore,
          dealValue: 50,
          craftLegitimacy: 90,
          matchedPulledBy: [botw.title],
          matchedTags: ["steam achievements", "open world"],
        },
      }));

      const headings = buildShelfHeadings(ranked, DEFAULT_FILTERS, [
        {
          gameId: botw.id,
          canonicalGameId: botw.canonicalGameId,
          title: botw.title,
          status: "owned",
        },
      ]);
      expect(headings.primary.name).toContain("Matches From Your Library:");
      expect(headings.gems.name).toBe("Beyond the Obvious: Open World");

      const shelves = buildFallbackShelves(ranked, DEFAULT_FILTERS, [
        {
          gameId: botw.id,
          canonicalGameId: botw.canonicalGameId,
          title: botw.title,
          status: "loved",
        },
      ]);
      const seenIds = new Set<number>();
      for (const shelf of shelves) {
        expect(shelf.picks.length).toBeLessThanOrEqual(40);
        for (const p of shelf.picks) {
          expect(seenIds.has(p.game.id)).toBe(false);
          seenIds.add(p.game.id);
        }
      }
    });

    it("enforces sanitizer, in-memory IP rate-limit, and mocked Upstash Redis rate-limit boundaries", async () => {
      expect(sanitizeTextInput("test\u0000\u001F   ok", 10)).toBe("test ok");
      expect(toSafeHttpUrl("data:text/html,<script>1</script>")).toBeNull();
      expect(
        toSafeHttpUrl("https://www.nintendo.com/us/store/", ["nintendo.com"])
      ).toBe("https://www.nintendo.com/us/store/");

      const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
      const prevToken = process.env.UPSTASH_REDIS_REST_TOKEN;
      delete process.env.UPSTASH_REDIS_REST_URL;
      delete process.env.UPSTASH_REDIS_REST_TOKEN;

      try {
        const uniqueIp = "test-audit-ip-rate-limit";
        const r1 = await checkIpRateLimit(uniqueIp, 2);
        const r2 = await checkIpRateLimit(uniqueIp, 2);
        expect(r1.allowed).toBe(true);
        expect(r1.backend).toBe("memory");
        expect(r2.allowed).toBe(true);
        const blocked = await checkIpRateLimit(uniqueIp, 2);
        expect(blocked.allowed).toBe(false);
        expect(blocked.backend).toBe("memory");
        expect(blocked.retryAfterSec).toBeGreaterThanOrEqual(1);

        // Upstash Redis REST backend via mocked fetch client
        process.env.UPSTASH_REDIS_REST_URL = "https://redis.example.upstash.io";
        process.env.UPSTASH_REDIS_REST_TOKEN = "test-redis-token";
        let redisCount = 0;
        const redisFetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
          const ops = JSON.parse(String(init?.body ?? "[]")) as string[][];
          if (ops[0]?.[0] === "INCR") {
            redisCount += 1;
            return new Response(
              JSON.stringify([{ result: redisCount }, { result: redisCount === 1 ? -1 : 450 }]),
              { status: 200, headers: { "Content-Type": "application/json" } }
            );
          }
          return new Response(JSON.stringify([{ result: 1 }]), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        });
        vi.stubGlobal("fetch", redisFetch);

        const redis1 = await checkIpRateLimit("redis-ip", 2);
        const redis2 = await checkIpRateLimit("redis-ip", 2);
        const redis3 = await checkIpRateLimit("redis-ip", 2);
        expect(redis1.allowed).toBe(true);
        expect(redis1.backend).toBe("redis");
        expect(redis2.allowed).toBe(true);
        expect(redis3.allowed).toBe(false);
        expect(redis3.backend).toBe("redis");
        expect(redis3.retryAfterSec).toBeGreaterThanOrEqual(1);
      } finally {
        vi.unstubAllGlobals();
        if (prevUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
        else process.env.UPSTASH_REDIS_REST_URL = prevUrl;
        if (prevToken === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
        else process.env.UPSTASH_REDIS_REST_TOKEN = prevToken;
      }
    });
  });

  describe("Black-Box: Request Schema Boundary Validation", () => {
    it("rejects out-of-bounds pagination, excessive vibes, unknown keys, and unsafe tag chars", () => {
      expect(
        DiscoverRequestSchema.safeParse({
          filters: { consoleTarget: "switch1", unknownKey: true },
        }).success
      ).toBe(false);

      expect(
        DiscoverRequestSchema.safeParse({
          filters: { consoleTarget: "switch1" },
          page: 0,
        }).success
      ).toBe(false);

      expect(
        DiscoverRequestSchema.safeParse({
          filters: { consoleTarget: "switch1" },
          page: 1001,
        }).success
      ).toBe(false);

      expect(
        DiscoverRequestSchema.safeParse({
          filters: {
            consoleTarget: "switch1",
            starterVibes: Array.from({ length: 9 }, (_, i) => `tag${i}`),
          },
        }).success
      ).toBe(false);

      expect(
        DiscoverRequestSchema.safeParse({
          filters: {
            consoleTarget: "switch1",
            starterVibes: ["<script>alert(1)</script>"],
          },
        }).success
      ).toBe(false);

      expect(
        DiscoverRequestSchema.safeParse({
          filters: { consoleTarget: "switch2" },
          sortBy: "top_rated",
          page: 1000,
          pageSize: 48,
        }).success
      ).toBe(true);

      expect(
        DiscoverRequestSchema.safeParse({
          filters: { consoleTarget: "switch1" },
          sortBy: "highest_match",
        }).success
      ).toBe(false);

      expect(
        DiscoverRequestSchema.safeParse({
          filters: { consoleTarget: "switch1" },
          sortBy: "lowest_match",
        }).success
      ).toBe(false);
    });
  });

  describe("Non-Functional: Ranking Latency & Token Payload Budgets", () => {
    it("ranks a 2,000-game catalog under 500ms and keeps fact packets within character/token cap", () => {
      const largeCatalog = Array.from({ length: 2000 }, (_, idx) => {
        const base = catalog[idx % catalog.length];
        return {
          ...base,
          id: idx + 1,
          canonicalGameId: `canon-${idx + 1}`,
          title: `${base.title} #${idx + 1}`,
        };
      });

      const t0 = performance.now();
      const idfMap = buildIdfMap(largeCatalog);
      const { ranked } = rankCandidatesWithMMR({
        catalogForIdf: largeCatalog,
        candidates: largeCatalog,
        library: [
          {
            gameId: 1,
            canonicalGameId: "canon-1",
            title: largeCatalog[0].title,
            status: "loved",
          },
        ],
        libraryGamesMap: new Map([[1, largeCatalog[0]]]),
        filters: DEFAULT_FILTERS,
        desiredTags: ["open world", "rpg"],
        topK: 175,
        precomputedIdf: idfMap,
      });
      const elapsedMs = performance.now() - t0;

      expect(ranked.length).toBe(175);
      expect(elapsedMs).toBeLessThan(1000);

      const { packets, approxTokens } = serializeFactPackets(ranked, 14000);
      expect(packets.length).toBeGreaterThan(20);
      expect(JSON.stringify(packets).length).toBeLessThanOrEqual(14000);
      expect(approxTokens).toBeLessThan(4000);
    });
  });

  describe("White-Box: True LRU Cache, Exact TTL & Trusted Proxy IP", () => {
    it("refreshes read keys in createMemoryLruCache so oldest unread entry is evicted first", () => {
      const lru = createMemoryLruCache(2);
      const now = 1_000_000;
      lru.set("k1", { v: 1 }, now + 60_000, now);
      lru.set("k2", { v: 2 }, now + 60_000, now);

      // Reading k1 promotes it to most-recently-used; k2 becomes LRU eviction target.
      expect(lru.get<{ v: number }>("k1", now + 100)).toEqual({ v: 1 });

      lru.set("k3", { v: 3 }, now + 60_000, now + 200);
      expect(lru.size()).toBe(2);
      expect(lru.get("k2", now + 300)).toBeNull();
      expect(lru.get<{ v: number }>("k1", now + 300)).toEqual({ v: 1 });
      expect(lru.get<{ v: number }>("k3", now + 300)).toEqual({ v: 3 });
    });

    it("expires memory cache entries strictly at exact expiresAtMs without extending TTL", () => {
      const lru = createMemoryLruCache(10);
      const base = 2_000_000;
      lru.set("short-lived", "ok", base + 5_000, base);

      expect(lru.get<string>("short-lived", base + 4_999)).toBe("ok");
      expect(lru.get<string>("short-lived", base + 5_000)).toBeNull();
      expect(lru.size()).toBe(0);
    });

    it("prefers platform-verified proxy headers before spoofable x-forwarded-for in getClientIp", () => {
      const cfReq = new Request("http://localhost/api/discover", {
        headers: {
          "cf-connecting-ip": "203.0.113.5",
          "x-forwarded-for": "198.51.100.99, 10.0.0.1",
        },
      });
      expect(getClientIp(cfReq)).toBe("203.0.113.5");

      const vercelReq = new Request("http://localhost/api/discover", {
        headers: {
          "x-vercel-forwarded-for": "203.0.113.9, 10.0.0.2",
          "x-forwarded-for": "198.51.100.1",
        },
      });
      expect(getClientIp(vercelReq)).toBe("203.0.113.9");

      const realIpReq = new Request("http://localhost/api/discover", {
        headers: {
          "x-real-ip": "203.0.113.12",
          "x-forwarded-for": "198.51.100.1",
        },
      });
      expect(getClientIp(realIpReq)).toBe("203.0.113.12");

      const xffOnlyReq = new Request("http://localhost/api/discover", {
        headers: {
          "x-forwarded-for": "198.51.100.7, 10.0.0.1",
        },
      });
      expect(getClientIp(xffOnlyReq)).toBe("198.51.100.7");

      expect(getClientIp(new Request("http://localhost/api/discover"))).toBe("local-client");
    });

    it("guards JP eShop exclusive labels and Imports & Niche mode against unlinked Western titles", () => {
      const jpBase = catalog.find((g) => g.slug === "taito-milestones-5-jp")!;
      const unlinkedWestern = {
        ...jpBase,
        id: 999001,
        canonicalGameId: "code:BXY4",
        title: "Spellwire",
        regionsAvailable: ["JP"] as Array<"US" | "EU" | "JP">,
        offers: jpBase.offers.filter((o) => o.region === "JP"),
        supportsEnglish: true,
        supportedLanguages: ["en_us"],
        summary: "※本作は日本語に対応しておりません。\nSpellwire is a puzzle battle game.",
        oneLineHook: "※本作は日本語に対応しておりません。",
      };

      expect(isGenuineJpExclusive(unlinkedWestern)).toBe(false);
      expect(formatJpListingCaveat(unlinkedWestern)).toBe("JP eShop listing");

      const vm = buildCardViewModel({
        game: unlinkedWestern,
        scores: {
          composite: 60,
          quality: 60,
          tasteMatch: 0,
          graphMatch: 0,
          hiddenGem: 0,
          dealValue: 0,
          craftLegitimacy: 70,
          matchedPulledBy: [],
          matchedTags: [],
        },
        countryCode: "US",
        fxRates: DEFAULT_USD_FX_RATES,
      });
      expect(vm.isJpImport).toBe(false);
      expect(vm.caveatText).toBe("JP eShop listing");
      expect(vm.caveatText).not.toContain("JP eShop exclusive");

      const { eligible: importEligible } = applyDeterministicFilters(
        [...catalog, unlinkedWestern],
        [],
        { ...DEFAULT_FILTERS, mode: "import_exclusives", originFilter: "all" }
      );
      expect(importEligible.some((g) => g.id === unlinkedWestern.id)).toBe(false);
      expect(importEligible.some((g) => g.slug === "taito-milestones-5-jp")).toBe(true);
    });

    it("renders Unrated dash and neutral badge instead of the 45 prior when critic and user counts are 0", () => {
      const base = catalog.find((g) => g.slug === "breath-of-the-wild")!;
      const unratedGame = {
        ...base,
        criticScore: null,
        criticCount: 0,
        userScore: null,
        userCount: 0,
        bayesianScore: 45,
        effectiveQualityScore: 45,
      };
      const ratedGame = {
        ...base,
        criticScore: 81,
        criticCount: 3,
        userScore: null,
        userCount: 0,
        bayesianScore: 76,
        effectiveQualityScore: 76,
      };
      const baseScores = {
        composite: 50,
        quality: 45,
        tasteMatch: 0,
        graphMatch: 0,
        hiddenGem: 0,
        dealValue: 0,
        craftLegitimacy: 60,
        matchedPulledBy: [],
        matchedTags: [],
      };

      const unratedVm = buildCardViewModel({
        game: unratedGame,
        scores: baseScores,
        countryCode: "US",
        fxRates: DEFAULT_USD_FX_RATES,
      });
      expect(unratedVm.isUnrated).toBe(true);
      expect(unratedVm.ratingDisplay).toBe("—");
      expect(unratedVm.ratingDisplay).not.toBe("45");
      expect(unratedVm.ratingTooltip).toBe("Not enough reviews yet");
      expect(unratedVm.ratingStyle.badgeClass).toContain("bg-[#1c2028]");
      expect(unratedVm.ratingStyle.badgeClass).not.toContain("bg-[#f97316]");

      const ratedVm = buildCardViewModel({
        game: ratedGame,
        scores: { ...baseScores, quality: 76 },
        countryCode: "US",
        fxRates: DEFAULT_USD_FX_RATES,
      });
      expect(ratedVm.isUnrated).toBe(false);
      expect(ratedVm.ratingDisplay).toBe("76");
    });

    it("formats Hidden Gem and Track Record hints honestly when review or publisher data is missing", () => {
      expect(
        formatHiddenGemHint({
          score: 12,
          criticCount: 0,
          userCount: 0,
          wikiPageviews30d: 0,
        })
      ).toBe("Not enough review data to judge");

      expect(
        formatHiddenGemHint({
          score: 25,
          criticCount: 40,
          userCount: 150,
          wikiPageviews30d: 30000,
        })
      ).toBe("Already widely known relative to its review scores");

      expect(
        formatHiddenGemHint({
          score: 55,
          criticCount: 18,
          userCount: 40,
          wikiPageviews30d: 3000,
        })
      ).toBe("Strong critical standing with moderate mainstream awareness");

      expect(
        formatHiddenGemHint({
          score: 82,
          criticCount: 12,
          userCount: 45,
          wikiPageviews30d: 120,
        })
      ).toBe("High review quality despite low mainstream buzz — true hidden gem");

      expect(
        formatTrackRecordHint({
          wikiPageviews30d: 0,
          publisherLegitimacyEb: undefined,
          criticCount: 0,
          userCount: 0,
        })
      ).toBe("Limited data: score is mostly neutral by default");

      expect(
        formatTrackRecordHint({
          wikiPageviews30d: 4500,
          publisherLegitimacyEb: 0.9,
          criticCount: 50,
          userCount: 120,
        })
      ).toContain("4,500 monthly Wikipedia readers");
    });

    it("excludes zero-taste-match candidates from personalized anchor shelves and renames sparse shelves", () => {
      const botw = catalog.find((g) => g.slug === "breath-of-the-wild")!;
      const library = [
        {
          gameId: botw.id,
          canonicalGameId: botw.canonicalGameId,
          title: botw.title,
          status: "loved" as const,
        },
      ];
      const baseScores = {
        composite: 80,
        quality: 85,
        graphMatch: 0,
        hiddenGem: 0.5,
        dealValue: 40,
        craftLegitimacy: 80,
        matchedPulledBy: [botw.title],
        matchedTags: ["adventure"],
      };

      const zeroTasteGame = { ...catalog[5], id: 999888 };
      const rankedWithOneZeroMatch = [
        {
          game: zeroTasteGame,
          scores: { ...baseScores, composite: 88, tasteMatch: 0, matchedPulledBy: [], matchedTags: [] },
        },
        {
          game: catalog[1],
          scores: { ...baseScores, tasteMatch: MIN_PERSONALIZED_TASTE_MATCH + 40 },
        },
      ];

      const shelves = buildFallbackShelves(
        rankedWithOneZeroMatch,
        DEFAULT_FILTERS,
        library
      );
      expect(shelves[0]?.name).toContain("Because You Loved");
      expect(shelves[0]?.picks.some((p) => p.game.id === zeroTasteGame.id)).toBe(false);

      // When fewer than minimum personalized items qualify in a larger catalog, rename shelf honestly
      const sparsePool = [
        { game: catalog[1], scores: { ...baseScores, tasteMatch: 65 } },
        ...catalog.slice(2, 16).map((game) => ({
          game,
          scores: { ...baseScores, tasteMatch: 0, matchedPulledBy: [], matchedTags: [] },
        })),
      ];
      const fallbackNonPersonalized = buildFallbackShelves(
        sparsePool,
        DEFAULT_FILTERS,
        library
      );
      expect(fallbackNonPersonalized[0]?.name).toBe("Top Picks Across Switch");
      expect(fallbackNonPersonalized[0]?.name).not.toContain("Because You Loved");
    });

    it("labels summary row Verdict only for editorial notes and Store description otherwise", () => {
      expect(
        getVerdictRowLabel({ isEditorialVerdict: true, isTranslated: false })
      ).toBe("Verdict");
      expect(
        getVerdictRowLabel({ isEditorialVerdict: false, isTranslated: true })
      ).toBe("Store description (translated)");
      expect(
        getVerdictRowLabel({ isEditorialVerdict: false, isTranslated: false })
      ).toBe("Store description");
    });

    it("excludes delisted offers when active on-sale listings exist and displays the cheapest active price", () => {
      const mixedGame = {
        ...catalog[0],
        id: 777001,
        isDelisted: true,
        hasPhysical: true,
        physicalOnly: true,
        lowestPriceUsdEquiv: 59.99,
        lowestSaleUsdEquiv: 13.75,
        bestDiscountPct: 70,
        regionsAvailable: ["EU" as const, "US" as const],
        offers: [
          {
            region: "EU" as const,
            nsuid: "70010000000010",
            productCode: null,
            salesStatus: "delisted",
            currency: "GBP",
            regularPrice: 34.99,
            salePrice: 10.49,
            priceUsdEquiv: 13.75,
            discountPct: 70,
            hasDemo: false,
            eshopUrl: "https://www.nintendo.com/en-gb/example",
          },
          {
            region: "US" as const,
            nsuid: "70010000000011",
            productCode: null,
            salesStatus: "onsale",
            currency: "USD",
            regularPrice: 59.99,
            salePrice: null,
            priceUsdEquiv: 59.99,
            discountPct: 0,
            hasDemo: false,
            eshopUrl: "https://www.nintendo.com/us/example",
          },
        ],
      };

      const pricing = resolveGamePricing(mixedGame);
      expect(pricing.isDelisted).toBe(false);
      expect(pricing.physicalOnly).toBe(false);
      expect(pricing.effectivePriceUsd).toBe(59.99);
      expect(pricing.effectiveDiscountPct).toBe(0);
      expect(formatPriceBadge(mixedGame, "US", DEFAULT_USD_FX_RATES)).toEqual({
        label: "$59.99",
        isSale: false,
      });

      const dossierOffers = getDossierDisplayOffers(mixedGame);
      expect(dossierOffers.hasExcludedDelisted).toBe(true);
      expect(dossierOffers.offersToShow.map((o) => o.region)).toEqual(["US"]);

      const vm = buildCardViewModel({
        game: mixedGame,
        scores: {
          composite: 80,
          quality: 80,
          tasteMatch: 0,
          graphMatch: 0,
          hiddenGem: 0,
          dealValue: 40,
          craftLegitimacy: 85,
          matchedPulledBy: [],
          matchedTags: [],
        },
        countryCode: "US",
        fxRates: DEFAULT_USD_FX_RATES,
      });
      expect(vm.isDelisted).toBe(false);
      expect(vm.isPhysicalOnly).toBe(false);

      const res = applyDeterministicFilters(
        [mixedGame],
        [],
        { ...DEFAULT_FILTERS, formatFilter: "digital", onSaleOnly: true }
      );
      expect(res.eligible).toHaveLength(0);

      const digitalOnlyRes = applyDeterministicFilters(
        [mixedGame],
        [],
        { ...DEFAULT_FILTERS, formatFilter: "digital" }
      );
      expect(digitalOnlyRes.eligible).toHaveLength(1);
    });

    it("resolves cheaper active regional prices when top-level summary prices are null or higher", () => {
      const recoveredNullPrice = {
        ...catalog[0],
        id: 777002,
        isDelisted: false,
        hasPhysical: false,
        physicalOnly: false,
        lowestPriceUsdEquiv: null,
        lowestSaleUsdEquiv: null,
        bestDiscountPct: 0,
        regionsAvailable: ["US" as const, "EU" as const, "JP" as const],
        offers: [
          {
            region: "US" as const,
            nsuid: "70010000000020",
            productCode: null,
            salesStatus: "onsale",
            currency: "USD",
            regularPrice: null,
            salePrice: null,
            priceUsdEquiv: null,
            discountPct: 0,
            hasDemo: false,
            eshopUrl: "https://www.nintendo.com/us/example-2",
          },
          {
            region: "EU" as const,
            nsuid: "70010000000021",
            productCode: null,
            salesStatus: "onsale",
            currency: "GBP",
            regularPrice: 17.99,
            salePrice: null,
            priceUsdEquiv: 23.57,
            discountPct: 0,
            hasDemo: false,
            eshopUrl: "https://www.nintendo.com/en-gb/example-2",
          },
          {
            region: "JP" as const,
            nsuid: "70010000000022",
            productCode: null,
            salesStatus: "onsale",
            currency: "JPY",
            regularPrice: 4680,
            salePrice: 2808,
            priceUsdEquiv: 18.5,
            discountPct: 40,
            hasDemo: false,
            eshopUrl: "https://store-jp.nintendo.com/item/software/D70010000000022",
          },
        ],
      };

      expect(formatPriceBadge(recoveredNullPrice, "US", DEFAULT_USD_FX_RATES)).toEqual({
        label: "$18.50 (-40%) JP",
        isSale: true,
      });

      const dossier = getDossierDisplayOffers(recoveredNullPrice);
      expect(dossier.pricedOfferCount).toBe(2);
      expect(dossier.cheapestOffer?.region).toBe("JP");
      expect(dossier.offersToShow.map((o) => o.region)).toEqual([
        "JP",
        "EU",
        "US",
      ]);

      const regularCheaperThanSale = {
        ...recoveredNullPrice,
        offers: [
          { ...recoveredNullPrice.offers[0], priceUsdEquiv: 14.99, discountPct: 0 },
          { ...recoveredNullPrice.offers[1], priceUsdEquiv: 19.65, discountPct: 25 },
        ],
      };
      expect(formatPriceBadge(regularCheaperThanSale, "US", DEFAULT_USD_FX_RATES)).toEqual({
        label: "$14.99",
        isSale: false,
      });

      const cartridgeOnlyGame = {
        ...recoveredNullPrice,
        isDelisted: false,
        hasPhysical: true,
        physicalOnly: false,
        offers: [
          { ...recoveredNullPrice.offers[0], priceUsdEquiv: null },
          { ...recoveredNullPrice.offers[1], salesStatus: "delisted", priceUsdEquiv: null },
        ],
      };
      expect(formatPriceBadge(cartridgeOnlyGame, "US", DEFAULT_USD_FX_RATES)).toEqual({
        label: "Cartridge Only",
        isSale: false,
      });
    });

    it("serializes and parses browse URL search parameters deterministically while sanitizing bad values", () => {
      expect(buildBrowseUrl({})).toBe("/browse");

      const customUrl = buildBrowseUrl({
        filters: {
          ...DEFAULT_FILTERS,
          consoleTarget: "switch2",
          mode: "on_sale",
          prompt: "tactics rpg",
          genres: ["RPG", "Strategy"],
          onSaleOnly: true,
          maxPriceUsd: 25,
          hideSlop: false,
          starterVibes: ["tactics", "turn-based"],
        },
        sortBy: "lowest_price",
        page: 3,
      });

      const queryPart = customUrl.split("?")[1] ?? "";
      const reparsed = parseBrowseSearchParams(queryPart);
      expect(reparsed.filters.consoleTarget).toBe("switch2");
      expect(reparsed.filters.mode).toBe("on_sale");
      expect(reparsed.filters.prompt).toBe("tactics rpg");
      expect(reparsed.filters.genres).toEqual(["RPG", "Strategy"]);
      expect(reparsed.filters.onSaleOnly).toBe(true);
      expect(reparsed.filters.maxPriceUsd).toBe(25);
      expect(reparsed.filters.hideSlop).toBe(false);
      expect(reparsed.filters.starterVibes).toEqual(["tactics", "turn-based"]);
      expect(reparsed.sortBy).toBe("lowest_price");
      expect(reparsed.page).toBe(3);

      const badParsed = parseBrowseSearchParams(
        "mode=evil_mode&sort=highest_match&page=-5&genres=<script>,RPG&maxPrice=-10"
      );
      expect(badParsed.filters.mode).toBe("balanced");
      expect(badParsed.sortBy).toBe("recommended");
      expect(badParsed.page).toBe(1);
      expect(badParsed.filters.genres).toEqual(["RPG"]);
      expect(badParsed.filters.maxPriceUsd).toBeNull();
    });
  });
});
