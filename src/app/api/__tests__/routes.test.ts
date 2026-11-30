import { createHash } from "node:crypto";
import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { POST as discoverPost } from "../discover/route";
import { GET as dlcGet } from "../dlc/route";
import { GET as fxGet } from "../fx/route";
import { POST as gameFitPost } from "../games/fit/route";
import { GET as gamesGet } from "../games/route";
import { GET as pricesGet } from "../prices/route";
import { POST as translatePost } from "../translate/route";
import { discoverCache, gameEshopOffers, games, publishers } from "@/db/schema";
import { getSeedCatalog } from "@/lib/__tests__/testCatalog";
import {
  DEFAULT_USD_FX_RATES,
  ESHOP_COUNTRIES,
  formatPriceFromUsd,
  isValidEshopCountryCode,
} from "@/lib/currency";
import { setCachedJson } from "@/lib/cache";
import { resetRateLimitStateForTests } from "@/lib/rateLimit";
import { PLAY_MOOD_PRESETS } from "@/lib/storage/playMoodPresets";
import { DiscoverRequestSchema } from "../discover/schema";
import type { DiscoverResponse } from "@/lib/types";
import {
  isEnglishLangTag,
  isJpDlcOrAddonBundleTitle,
} from "../../../../scripts/sync/sources/eshop";
import { isEnglishTag, sanitizeEnglishTags } from "@/lib/tags";
import {
  safePublicApiError,
  sanitizeTextInput,
  toSafeHttpUrl,
} from "@/lib/security/inputSanitizer";
import { escapeLikePattern } from "@/lib/catalog/sqlFastPath";

const fixtureCatalog = getSeedCatalog();
const fixtureGamesRows = fixtureCatalog.map((g) => ({
  ...g,
  publisherId: 1,
  enrichedAt: null,
}));
const fixtureOfferRows = fixtureCatalog.flatMap((g) =>
  g.offers.map((o, idx) => ({
    id: g.id * 10 + idx,
    gameId: g.id,
    region: o.region,
    nsuid: o.nsuid,
    productCode: o.productCode,
    salesStatus: o.salesStatus,
    currency: o.currency,
    regularPrice: o.regularPrice,
    salePrice: o.salePrice,
    priceUsdEquiv: o.priceUsdEquiv,
    discountPct: o.discountPct,
    obsDays90d: 1,
    deepSaleDays90d: 0,
    hasDemo: o.hasDemo,
    eshopUrl: o.eshopUrl,
  }))
);
const fixturePublishers = [
  {
    id: 1,
    name: "Nintendo",
    normalizedName: "nintendo",
    totalTitles: 10,
    validatedTitles: 10,
    spamTitles: 0,
    legitimacyEb: 0.9,
    isSlopMill: false,
  },
];

vi.mock("@/db/client", () => {
  const createChain = (rows: unknown[]) => {
    const promise = Promise.resolve(rows) as Promise<unknown[]> & {
      orderBy: () => typeof promise;
      limit: () => typeof promise;
      where: () => typeof promise;
    };
    promise.orderBy = () => promise;
    promise.limit = () => promise;
    promise.where = () => promise;
    return promise;
  };

  return {
    isDatabaseConfigured: () => true,
    getDb: () => ({
      select: () => ({
        from: (table: unknown) => {
          if (table === games) return createChain(fixtureGamesRows);
          if (table === gameEshopOffers) return createChain(fixtureOfferRows);
          if (table === publishers) return createChain(fixturePublishers);
          if (table === discoverCache) return createChain([]);
          return createChain([]);
        },
      }),
      insert: () => ({
        values: () => ({
          onConflictDoUpdate: async () => [],
        }),
      }),
      update: () => ({
        set: () => ({
          where: async () => [],
        }),
      }),
    }),
  };
});

describe("API Route Integration Tests", () => {
  it("GET /api/games filters by query and hides slop by default", async () => {
    const req = new NextRequest("http://localhost:3000/api/games?q=Stardew&limit=10");
    const res = await gamesGet(req);
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      games: Array<{ title: string }>;
      dataSourceMode: string;
    };
    expect(json.dataSourceMode).toBe("postgres");
    expect(json.games.some((g) => g.title === "Stardew Valley")).toBe(true);

    const slopReq = new NextRequest(
      "http://localhost:3000/api/games?q=Zeldon&hideSlop=true"
    );
    const slopRes = await gamesGet(slopReq);
    const slopJson = (await slopRes.json()) as { games: Array<{ title: string }> };
    expect(slopJson.games).toHaveLength(0);
  });

  it("POST /api/discover returns 400 on malformed JSON and excludes owned canonical games + hits cache on repeat", async () => {
    const badReq = new Request("http://localhost:3000/api/discover", {
      method: "POST",
      body: "{bad",
    });
    const badRes = await discoverPost(badReq);
    expect(badRes.status).toBe(400);

    // Fetch BOTW from catalog first
    const botwRes = await gamesGet(
      new NextRequest("http://localhost:3000/api/games?q=Breath%20of%20the%20Wild")
    );
    const botwData = (await botwRes.json()) as {
      games: Array<{ id: number; canonicalGameId: string; title: string }>;
    };
    const botw = botwData.games.find((g) => g.title.includes("Breath of the Wild"))!;

    const payload = {
      filters: {
        consoleTarget: "switch1",
        mode: "balanced",
        prompt: "open world exploration not Zelda",
        hideSlop: true,
      },
      library: [
        {
          gameId: botw.id,
          canonicalGameId: botw.canonicalGameId,
          title: botw.title,
          status: "loved",
        },
      ],
    };

    const req1 = new Request("http://localhost:3000/api/discover", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.1" },
      body: JSON.stringify(payload),
    });
    const res1 = await discoverPost(req1);
    expect(res1.status).toBe(200);
    const data1 = (await res1.json()) as DiscoverResponse;
    expect(data1.meta.cacheHit).toBe(false);
    expect(data1.shelves.length).toBeGreaterThan(0);
    expect(
      data1.browseResults.some((r) => r.game.title.includes("Zelda"))
    ).toBe(false);

    // Identical repeat request hits discover cache
    const req2 = new Request("http://localhost:3000/api/discover", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.1" },
      body: JSON.stringify(payload),
    });
    const res2 = await discoverPost(req2);
    const data2 = (await res2.json()) as DiscoverResponse;
    expect(data2.meta.cacheHit).toBe(true);
  });

  it("GET /api/games supports hideSlop=false, A-Z sorting, and 30-item offset append; POST /api/discover supports mode=all pagination", async () => {
    const resPage1 = await gamesGet(
      new NextRequest(
        "http://localhost:3000/api/games?hideSlop=false&sort=az&limit=30&offset=0"
      )
    );
    expect(resPage1.status).toBe(200);
    const page1Json = (await resPage1.json()) as {
      games: Array<{ title: string }>;
      total: number;
      hasMore: boolean;
    };
    expect(page1Json.games.length).toBe(30);
    expect(page1Json.total).toBeGreaterThan(30);
    expect(page1Json.hasMore).toBe(true);
    expect(
      page1Json.games[0].title.localeCompare(
        page1Json.games[1].title,
        undefined,
        { sensitivity: "base" }
      )
    ).toBeLessThanOrEqual(0);

    const resPage2 = await gamesGet(
      new NextRequest(
        "http://localhost:3000/api/games?hideSlop=false&sort=az&limit=30&offset=30"
      )
    );
    const page2Json = (await resPage2.json()) as {
      games: Array<{ title: string }>;
      hasMore: boolean;
    };
    expect(page2Json.games.length).toBeGreaterThan(0);
    expect(page2Json.hasMore).toBe(false);

    const allReq = new Request("http://localhost:3000/api/discover", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.2" },
      body: JSON.stringify({
        filters: {
          consoleTarget: "switch1",
          mode: "all",
          hideSlop: false,
          hideCloud: false,
          originFilter: "all",
        },
        library: [],
        page: 1,
        pageSize: 12,
      }),
    });
    const allRes = await discoverPost(allReq);
    expect(allRes.status).toBe(200);
    const allData = (await allRes.json()) as DiscoverResponse;
    expect(allData.shelves).toHaveLength(0);
    expect(allData.browseResults).toHaveLength(12);
    expect(allData.meta.page).toBe(1);
    expect(allData.meta.pageSize).toBe(12);
    expect(allData.meta.totalPages).toBeGreaterThan(1);
  });

  it("POST /api/discover fills full pageSize of non-shelf browseResults on Page 1", async () => {
    const req = new Request("http://localhost:3000/api/discover", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.3" },
      body: JSON.stringify({
        filters: {
          consoleTarget: "switch1",
          mode: "short_picks",
          maxHours: 20,
          hideSlop: false,
          hideCloud: false,
          originFilter: "all",
        },
        library: [],
        sortBy: "recommended",
        page: 1,
        pageSize: 6,
      }),
    });
    const res = await discoverPost(req);
    expect(res.status).toBe(200);
    const data = (await res.json()) as DiscoverResponse;
    const shelfIds = new Set(
      data.shelves.flatMap((s) => s.picks.map((p) => p.game.id))
    );
    expect(shelfIds.size).toBeGreaterThan(0);
    for (const r of data.browseResults) {
      expect(shelfIds.has(r.game.id)).toBe(false);
    }
    expect(data.browseResults.length).toBe(
      Math.min(6, data.meta.browseTotal ?? 0)
    );
  });

  it("POST /api/translate validates input, uses free translation API on miss, and serves cached English translations", async () => {
    const badRes = await translatePost(
      new Request("http://localhost:3000/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "   " }),
      })
    );
    expect(badRes.status).toBe(400);

    const freshText = "星々の海を旅するロールプレイングゲーム。";
    const mockTranslateFetch = vi.fn(async () => ({
      ok: true,
      json: async () => [[["A role-playing game about traveling the sea of stars."]]],
    }));
    vi.stubGlobal("fetch", mockTranslateFetch);
    try {
      const freshRes = await translatePost(
        new Request("http://localhost:3000/api/translate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: freshText }),
        })
      );
      expect(freshRes.status).toBe(200);
      const freshJson = (await freshRes.json()) as {
        translated: string;
        cached: boolean;
      };
      expect(freshJson.cached).toBe(false);
      expect(freshJson.translated).toContain("sea of stars");
    } finally {
      vi.unstubAllGlobals();
    }

    const jpText = "未知の惑星を探索するアクションアドベンチャー。";
    const cacheKey = `tr:${createHash("sha256").update(jpText).digest("hex")}`;
    await setCachedJson(
      cacheKey,
      { translated: "An action adventure where you explore an unknown planet." },
      24
    );

    const okRes = await translatePost(
      new Request("http://localhost:3000/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: jpText }),
      })
    );
    expect(okRes.status).toBe(200);
    const okJson = (await okRes.json()) as { translated: string; cached: boolean };
    expect(okJson.cached).toBe(true);
    expect(okJson.translated).toContain("unknown planet");
  });

  it("GET /api/dlc validates title, filters matching EU eShop DLCs, and caches results", async () => {
    const missingRes = await dlcGet(new Request("http://localhost:3000/api/dlc"));
    expect(missingRes.status).toBe(400);

    const mockFetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        response: {
          docs: [
            {
              fs_id: "9001",
              title: "Mario Kart 8 Deluxe – Booster Course Pass",
              related_game_id_s: "1173281",
              related_game_title_s: "Mario Kart™ 8 Deluxe",
              price_regular_f: 22.49,
              price_has_discount_b: false,
              pretty_date_s: "18/03/2022",
              url: "/en-gb/DLC/Booster-Course-Pass-9001.html",
            },
            {
              fs_id: "9002",
              title: "Unrelated Expansion",
              related_game_id_s: "999999",
              related_game_title_s: "Other Game",
              price_regular_f: 9.99,
            },
          ],
        },
      }),
    }));
    vi.stubGlobal("fetch", mockFetch);

    try {
      const req1 = new Request(
        "http://localhost:3000/api/dlc?gameId=777&title=Mario%20Kart%208%20Deluxe&euUrl=https://www.nintendo.com/en-gb/Games/Nintendo-Switch-games/Mario-Kart-8-Deluxe-1173281.html"
      );
      const res1 = await dlcGet(req1);
      expect(res1.status).toBe(200);
      const json1 = (await res1.json()) as {
        dlcs: Array<{ title: string; priceFormatted: string | null }>;
        cached: boolean;
      };
      expect(json1.cached).toBe(false);
      expect(json1.dlcs).toHaveLength(1);
      expect(json1.dlcs[0].title).toContain("Booster Course Pass");
      expect(json1.dlcs[0].priceFormatted).toBe("£22.49");

      const res2 = await dlcGet(req1);
      const json2 = (await res2.json()) as { dlcs: unknown[]; cached: boolean };
      expect(json2.cached).toBe(true);
      expect(json2.dlcs).toHaveLength(1);
      expect(mockFetch).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("Search supports acronyms (BOTW), game IDs/NSUIDs, and order-independent keywords in both /api/games and /api/discover", async () => {
    const botw = fixtureCatalog.find((g) =>
      g.title.includes("Breath of the Wild")
    )!;
    const offerId = botw.offers[0]?.nsuid ?? String(botw.id);

    // 1. Acronym search in /api/games
    const acronymRes = await gamesGet(
      new NextRequest("http://localhost:3000/api/games?q=BOTW&limit=10")
    );
    const acronymJson = (await acronymRes.json()) as {
      games: Array<{ id: number; title: string }>;
    };
    expect(acronymJson.games[0]?.id).toBe(botw.id);

    // 2. Game ID / NSUID search in /api/games
    const idRes = await gamesGet(
      new NextRequest(
        `http://localhost:3000/api/games?q=${encodeURIComponent(offerId)}&limit=10`
      )
    );
    const idJson = (await idRes.json()) as {
      games: Array<{ id: number; title: string }>;
    };
    expect(idJson.games.some((g) => g.id === botw.id)).toBe(true);

    // 3. Top search bar (/api/discover) with explicit acronym even when owned
    const discoverAcronymRes = await discoverPost(
      new Request("http://localhost:3000/api/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.8" },
        body: JSON.stringify({
          filters: {
            consoleTarget: "switch1",
            mode: "balanced",
            prompt: "BOTW",
            hideSlop: true,
          },
          library: [
            {
              gameId: botw.id,
              canonicalGameId: botw.canonicalGameId,
              title: botw.title,
              status: "owned",
            },
          ],
          page: 1,
          pageSize: 12,
        }),
      })
    );
    expect(discoverAcronymRes.status).toBe(200);
    const discoverAcronymData =
      (await discoverAcronymRes.json()) as DiscoverResponse;
    expect(discoverAcronymData.shelves).toHaveLength(0);
    expect(discoverAcronymData.browseResults[0]?.game.id).toBe(botw.id);

    // 4. Multi-word keyword search ("open world") returns matching catalog items cleanly
    const kwRes = await discoverPost(
      new Request("http://localhost:3000/api/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.9" },
        body: JSON.stringify({
          filters: {
            consoleTarget: "switch1",
            mode: "balanced",
            prompt: "open world",
            hideSlop: true,
          },
          library: [],
          page: 1,
          pageSize: 12,
        }),
      })
    );
    expect(kwRes.status).toBe(200);
    const kwData = (await kwRes.json()) as DiscoverResponse;
    expect(kwData.browseResults.length).toBeGreaterThan(0);
    expect(
      kwData.browseResults.some((r) => r.game.id === botw.id)
    ).toBe(true);
  });

  it("POST /api/discover supports multi-genre filters and exposes availableGenres", async () => {
    const res = await discoverPost(
      new Request("http://localhost:3000/api/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.10" },
        body: JSON.stringify({
          filters: {
            consoleTarget: "switch1",
            mode: "all",
            genres: ["Puzzle", "Racing"],
            hideSlop: false,
            hideCloud: false,
            originFilter: "all",
          },
          library: [],
          page: 1,
          pageSize: 20,
        }),
      })
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as DiscoverResponse;
    expect(Array.isArray(data.meta.availableGenres)).toBe(true);
    expect(data.meta.availableGenres?.length).toBeGreaterThan(3);
    expect(data.browseResults.length).toBeGreaterThan(0);
    for (const r of data.browseResults) {
      const lowers = r.game.genres.map((g) => g.toLowerCase());
      expect(
        lowers.some((g) => g.includes("puzzle") || g.includes("racing"))
      ).toBe(true);
    }
  });

  it("dedicated Nintendo eShop currencies & GET /api/fx work accurately", async () => {
    expect(ESHOP_COUNTRIES[0]).toEqual({
      countryCode: "US",
      countryName: "United States",
      currency: "USD",
    });
    expect(isValidEshopCountryCode("JP")).toBe(true);
    expect(isValidEshopCountryCode("SG")).toBe(true);
    expect(isValidEshopCountryCode("PH")).toBe(true);
    expect(isValidEshopCountryCode("RO")).toBe(true);
    // Countries without dedicated full Nintendo eShop are excluded
    expect(isValidEshopCountryCode("ID")).toBe(false);
    expect(isValidEshopCountryCode("VN")).toBe(false);
    expect(isValidEshopCountryCode("IN")).toBe(false);
    expect(isValidEshopCountryCode("RU")).toBe(false);

    expect(formatPriceFromUsd(19.99, "US", DEFAULT_USD_FX_RATES)).toBe("$19.99");
    expect(
      formatPriceFromUsd(10, "JP", { ...DEFAULT_USD_FX_RATES, JPY: 155 })
    ).toBe("¥1,550");
    expect(
      formatPriceFromUsd(10, "SG", { ...DEFAULT_USD_FX_RATES, SGD: 1.35 })
    ).toBe("S$13.50");

    const fxMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          rates: { ...DEFAULT_USD_FX_RATES, JPY: 158.2, EUR: 0.91 },
          time_last_update_utc: "Mon, 30 Nov 2026 00:00:01 +0000",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    const prevFetch = globalThis.fetch;
    globalThis.fetch = fxMock as unknown as typeof fetch;
    try {
      const res1 = await fxGet();
      expect(res1.status).toBe(200);
      const data1 = (await res1.json()) as {
        base: string;
        rates: Record<string, number>;
        cached: boolean;
      };
      expect(data1.base).toBe("USD");
      expect(data1.rates.USD).toBe(1);
      expect(data1.rates.JPY).toBe(158.2);

      // Second call uses in-memory cache without re-fetching
      const res2 = await fxGet();
      const data2 = (await res2.json()) as { cached: boolean };
      expect(data2.cached).toBe(true);
      expect(fxMock).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.fetch = prevFetch;
    }

    // JP English-support & DLC bundle detection helpers
    expect(isEnglishLangTag("en")).toBe(true);
    expect(isEnglishLangTag("en_US")).toBe(true);
    expect(isEnglishLangTag("英語")).toBe(true);
    expect(isEnglishLangTag("ja")).toBe(false);
    expect(isJpDlcOrAddonBundleTitle("追加パズルパックセットVol.26")).toBe(true);
    expect(isJpDlcOrAddonBundleTitle("Barbie™ Rewind - Season Pass")).toBe(true);
    expect(isJpDlcOrAddonBundleTitle("Karous -The Blur of Re:venant- New Order")).toBe(false);
  });

  it("POST /api/discover supports expanded discovery modes cleanly", async () => {
    const topRes = await discoverPost(
      new Request("http://localhost:3000/api/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.11" },
        body: JSON.stringify({
          filters: { consoleTarget: "switch1", mode: "top_rated" },
          library: [],
          page: 1,
          pageSize: 12,
        }),
      })
    );
    expect(topRes.status).toBe(200);
    const topData = (await topRes.json()) as DiscoverResponse;
    expect(topData.browseResults.length).toBeGreaterThan(0);
    for (const r of topData.browseResults) {
      expect(r.game.effectiveQualityScore).toBeGreaterThanOrEqual(80);
    }

    const physRes = await discoverPost(
      new Request("http://localhost:3000/api/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.12" },
        body: JSON.stringify({
          filters: { consoleTarget: "switch1", mode: "physical_editions" },
          library: [],
          page: 1,
          pageSize: 12,
        }),
      })
    );
    expect(physRes.status).toBe(200);
    const physData = (await physRes.json()) as DiscoverResponse;
    expect(physData.browseResults.length).toBeGreaterThan(0);
    for (const r of physData.browseResults) {
      expect(r.game.hasPhysical).toBe(true);
    }

    // Modes enforce their constraints cleanly even without mutating sidebar fields
    const shortOnlyRes = await discoverPost(
      new Request("http://localhost:3000/api/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.13" },
        body: JSON.stringify({
          filters: {
            consoleTarget: "switch1",
            mode: "short_picks",
            genre: "Adventure",
            hideSlop: false,
            originFilter: "all",
          },
          library: [],
          page: 1,
          pageSize: 12,
        }),
      })
    );
    expect(shortOnlyRes.status).toBe(200);
    const shortOnlyData = (await shortOnlyRes.json()) as DiscoverResponse;
    for (const r of shortOnlyData.browseResults) {
      if (r.game.hltbMainH != null) {
        expect(r.game.hltbMainH).toBeLessThanOrEqual(20);
      }
      expect(r.game.genres.some((g) => g.toLowerCase().includes("adventure"))).toBe(true);
    }
  });

  it("sanitizeEnglishTags translates Russian tags and filters non-English scripts cleanly", () => {
    const cleaned = sanitizeEnglishTags([
      "Singleplayer",
      "Для одного игрока",
      "Экшен",
      "Отличный саундтрек",
      "日本語タグ",
      "Indie",
    ]);
    expect(cleaned).toEqual(["Singleplayer", "Action", "Great Soundtrack", "Indie"]);
    expect(isEnglishTag("Action")).toBe(true);
    expect(isEnglishTag("Экшен")).toBe(false);
    expect(isEnglishTag("日本語")).toBe(false);
  });

  it("blocks dangerous input payloads, unsafe URLs, non-Japanese translate spam, and SQL schema error leaks", async () => {
    // Injection / HTML payloads inside structured identifier and genre fields are rejected (400)
    const poisonedIdRes = await discoverPost(
      new Request("http://localhost:3000/api/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.21" },
        body: JSON.stringify({
          filters: { consoleTarget: "switch1", mode: "balanced" },
          library: [
            {
              gameId: 1,
              canonicalGameId: "tid:1'; DROP TABLE games;--",
              title: "Test",
              status: "loved",
            },
          ],
        }),
      })
    );
    expect(poisonedIdRes.status).toBe(400);

    const poisonedGenreRes = await discoverPost(
      new Request("http://localhost:3000/api/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.22" },
        body: JSON.stringify({
          filters: {
            consoleTarget: "switch1",
            mode: "balanced",
            genres: ["<script>alert(1)</script>"],
          },
          library: [],
        }),
      })
    );
    expect(poisonedGenreRes.status).toBe(400);

    // Oversized JSON payload returns 413 cleanly
    const hugeBody = JSON.stringify({
      filters: { consoleTarget: "switch1", prompt: "x".repeat(70_000) },
    });
    const hugeRes = await discoverPost(
      new Request("http://localhost:3000/api/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.23" },
        body: hugeBody,
      })
    );
    expect(hugeRes.status).toBe(413);

    // /api/translate blocks non-Japanese payloads from abusing upstream or cache
    const nonJpTranslate = await translatePost(
      new Request("http://localhost:3000/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.24" },
        body: JSON.stringify({ text: "SELECT * FROM games; -- spam" }),
      })
    );
    expect(nonJpTranslate.status).toBe(400);

    // Unknown extra fields, unknown query params, and non-JSON Content-Type are blocked cleanly (400)
    const unknownKeyRes = await discoverPost(
      new Request("http://localhost:3000/api/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.25" },
        body: JSON.stringify({
          filters: { consoleTarget: "switch1", mode: "balanced" },
          library: [],
          adminOverride: true,
        }),
      })
    );
    expect(unknownKeyRes.status).toBe(400);

    const nonJsonCtRes = await discoverPost(
      new Request("http://localhost:3000/api/discover", {
        method: "POST",
        headers: { "Content-Type": "text/plain", "x-forwarded-for": "10.0.0.26" },
        body: JSON.stringify({ filters: { consoleTarget: "switch1" } }),
      })
    );
    expect(nonJsonCtRes.status).toBe(400);

    const unknownGamesParam = await gamesGet(
      new NextRequest("http://localhost:3000/api/games?q=Zelda&inject=1")
    );
    expect(unknownGamesParam.status).toBe(400);

    const unknownDlcParam = await dlcGet(
      new Request("http://localhost:3000/api/dlc?title=Zelda&bypass=true")
    );
    expect(unknownDlcParam.status).toBe(400);

    const unknownFxParam = await fxGet(
      new Request("http://localhost:3000/api/fx?override=1")
    );
    expect(unknownFxParam.status).toBe(400);

    // URL & text sanitizers strip control chars and reject non-http(s) or untrusted hosts
    expect(sanitizeTextInput("Hello\u0000\u0007   World", 50)).toBe("Hello World");
    expect(toSafeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(toSafeHttpUrl("https://evil.example.com/eshop", ["nintendo.com"])).toBeNull();
    expect(toSafeHttpUrl("https://www.nintendo.com/en-gb/test", ["nintendo.com"])).toBe(
      "https://www.nintendo.com/en-gb/test"
    );

    // Error sanitizer hides raw Drizzle SQL query strings from HTTP clients
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const publicMsg = safePublicApiError(
        "[test]",
        new Error('Failed query: select "id", "search_tsv" from "games"'),
        "Catalog service is temporarily unavailable."
      );
      expect(publicMsg).toBe("Catalog service is temporarily unavailable.");
      expect(publicMsg).not.toContain("select");
      expect(publicMsg).not.toContain("games");
    } finally {
      errSpy.mockRestore();
    }

    // Supports deep catalog pagination (pages 200-210+) while still rejecting extreme bounds
    const page205Res = await discoverPost(
      new Request("http://localhost:3000/api/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.27" },
        body: JSON.stringify({
          filters: { consoleTarget: "switch1", mode: "all" },
          library: [],
          page: 205,
        }),
      })
    );
    expect(page205Res.status).toBe(200);

    const extremePageRes = await discoverPost(
      new Request("http://localhost:3000/api/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.28" },
        body: JSON.stringify({
          filters: { consoleTarget: "switch1", mode: "all" },
          library: [],
          page: 1001,
        }),
      })
    );
    expect(extremePageRes.status).toBe(400);

    // Escapes SQL LIKE wildcards so malicious %/_ search input cannot cause wildcard DoS
    expect(escapeLikePattern("100%_test\\path")).toBe("100\\%\\_test\\\\path");
  });

  it("produces dynamic personalized shelf titles for loved games and Play Mood presets", async () => {
    // Every PLAY_MOOD_PRESET vibe passes strict DiscoverRequestSchema validation
    for (const preset of PLAY_MOOD_PRESETS) {
      const parsed = DiscoverRequestSchema.safeParse({
        filters: { consoleTarget: "switch1", starterVibes: preset.vibes },
        library: [],
      });
      expect(parsed.success).toBe(true);
    }

    const botw = fixtureCatalog.find((g) => g.title.includes("Breath of the Wild"))!;

    const lovedRes = await discoverPost(
      new Request("http://localhost:3000/api/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.31" },
        body: JSON.stringify({
          filters: { consoleTarget: "switch1", mode: "balanced" },
          library: [
            {
              gameId: botw.id,
              canonicalGameId: botw.canonicalGameId,
              title: botw.title,
              status: "loved",
            },
          ],
          page: 1,
        }),
      })
    );
    expect(lovedRes.status).toBe(200);
    const lovedData = (await lovedRes.json()) as DiscoverResponse;
    expect(lovedData.meta.coldStart).toBe(false);
    expect(lovedData.shelves[0]?.name).toContain("Because You Loved");
    expect(lovedData.shelves[0]?.name).toContain(botw.title);

    const moodRes = await discoverPost(
      new Request("http://localhost:3000/api/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.32" },
        body: JSON.stringify({
          filters: {
            consoleTarget: "switch1",
            mode: "balanced",
            starterVibes: ["cozy", "farming"],
          },
          library: [],
          page: 1,
        }),
      })
    );
    expect(moodRes.status).toBe(200);
    const moodData = (await moodRes.json()) as DiscoverResponse;
    expect(moodData.meta.coldStart).toBe(false);
    expect(moodData.shelves[0]?.name).toContain("Matched to Your Mood");
  });

  it("handles natural-language prompts like 'i want to play genshin like games' without dumping unrelated shooters/deckbuilders", async () => {
    const genshinBalancedRes = await discoverPost(
      new Request("http://localhost:3000/api/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.33" },
        body: JSON.stringify({
          filters: {
            consoleTarget: "switch1",
            mode: "balanced",
            prompt: "i want to play genshin like games",
          },
          library: [],
          page: 1,
        }),
      })
    );
    expect(genshinBalancedRes.status).toBe(200);
    const balancedData = (await genshinBalancedRes.json()) as DiscoverResponse;
    expect(balancedData.meta.coldStart).toBe(false);
    const allPicks = [
      ...balancedData.shelves.flatMap((s) => s.picks),
      ...balancedData.browseResults,
    ];
    expect(allPicks.length).toBeGreaterThan(0);
    // Excluded card/deckbuilder genres when user asks for open-world Genshin-like ARPGs
    expect(allPicks.some((r) => r.game.slug === "slay-the-spire")).toBe(false);

    // In mode="all" (like the user's List view screenshot), top matches go directly into browseResults
    const genshinAllRes = await discoverPost(
      new Request("http://localhost:3000/api/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.34" },
        body: JSON.stringify({
          filters: {
            consoleTarget: "switch1",
            mode: "all",
            prompt: "i want to play genshin like games",
          },
          library: [],
          page: 1,
        }),
      })
    );
    expect(genshinAllRes.status).toBe(200);
    const allData = (await genshinAllRes.json()) as DiscoverResponse;
    expect(allData.browseResults.some((r) => r.game.slug === "slay-the-spire")).toBe(false);
    const topTitles = allData.browseResults.slice(0, 6).map((r) => r.game.title);
    expect(
      topTitles.some(
        (t) =>
          t.includes("Breath of the Wild") ||
          t.includes("Immortals Fenyx") ||
          t.includes("Dragon's Dogma") ||
          t.includes("Xenoblade")
      )
    ).toBe(true);
  });

  it("sorts catalog results by top_rated/lowest_price and rejects removed match sorts", async () => {
    const botw = fixtureCatalog.find((g) => g.title.includes("Breath of the Wild"))!;
    const makeSortReq = (sortBy: string, ip: string) =>
      discoverPost(
        new Request("http://localhost:3000/api/discover", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
          body: JSON.stringify({
            filters: { consoleTarget: "switch1", mode: "all" },
            library: [
              {
                gameId: botw.id,
                canonicalGameId: botw.canonicalGameId,
                title: botw.title,
                status: "loved",
              },
            ],
            sortBy,
            page: 1,
            pageSize: 12,
          }),
        })
      );

    const [topRes, priceRes, rejHighRes, rejLowRes] = await Promise.all([
      makeSortReq("top_rated", "10.0.0.35"),
      makeSortReq("lowest_price", "10.0.0.36"),
      makeSortReq("highest_match", "10.0.0.39"),
      makeSortReq("lowest_match", "10.0.0.40"),
    ]);
    expect(topRes.status).toBe(200);
    expect(priceRes.status).toBe(200);
    expect(rejHighRes.status).toBe(400);
    expect(rejLowRes.status).toBe(400);

    const topData = (await topRes.json()) as DiscoverResponse;
    expect(topData.browseResults[0]?.game.effectiveQualityScore).toBeGreaterThanOrEqual(
      topData.browseResults[topData.browseResults.length - 1]?.game.effectiveQualityScore ?? 0
    );

    // Owned-only My Library entries (with 0 Loved and empty search prompt) also personalize recommendations
    const ownedOnlyRes = await discoverPost(
      new Request("http://localhost:3000/api/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.37" },
        body: JSON.stringify({
          filters: { consoleTarget: "switch1", mode: "balanced", prompt: "" },
          library: [
            {
              gameId: botw.id,
              canonicalGameId: botw.canonicalGameId,
              title: botw.title,
              status: "owned",
            },
          ],
          sortBy: "recommended",
          page: 1,
        }),
      })
    );
    expect(ownedOnlyRes.status).toBe(200);
    const ownedData = (await ownedOnlyRes.json()) as DiscoverResponse;
    expect(ownedData.meta.coldStart).toBe(false);
    expect(ownedData.shelves[0]?.name).toContain("Matches From Your Library");
    const topMatchPct = Math.round(ownedData.shelves[0]?.picks[0]?.scores.tasteMatch ?? 0);
    expect(topMatchPct).toBeGreaterThan(25);

    // Direct search input ("BOTW") computes real query relevance tasteMatch scores (never 17%)
    const directRes = await discoverPost(
      new Request("http://localhost:3000/api/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.38" },
        body: JSON.stringify({
          filters: { consoleTarget: "switch1", mode: "all", prompt: "BOTW" },
          library: [],
          sortBy: "recommended",
          page: 1,
        }),
      })
    );
    expect(directRes.status).toBe(200);
    const directData = (await directRes.json()) as DiscoverResponse;
    expect(directData.browseResults[0]?.game.title).toContain("Breath of the Wild");
    expect(Math.round(directData.browseResults[0]?.scores.tasteMatch ?? 0)).toBeGreaterThanOrEqual(85);
  });

  it("POST /api/translate enforces the daily global cap (429) across both Redis and fallback backends", async () => {
    const prevCap = process.env.TRANSLATE_DAILY_CAP;
    const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
    const prevToken = process.env.UPSTASH_REDIS_REST_TOKEN;
    resetRateLimitStateForTests();
    process.env.TRANSLATE_DAILY_CAP = "2";
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;

    const jpText = "未知の惑星を探索するアクションアドベンチャー。";
    await setCachedJson(
      `tr:${createHash("sha256").update(jpText).digest("hex")}`,
      { translated: "An action adventure where you explore an unknown planet." },
      24
    );

    try {
      const makeTranslateReq = (ip: string) =>
        translatePost(
          new Request("http://localhost:3000/api/translate", {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
            body: JSON.stringify({ text: jpText }),
          })
        );

      expect((await makeTranslateReq("10.0.1.1")).status).toBe(200);
      expect((await makeTranslateReq("10.0.1.2")).status).toBe(200);
      const blocked = await makeTranslateReq("10.0.1.3");
      expect(blocked.status).toBe(429);
      expect(blocked.headers.get("Retry-After")).toBeTruthy();

      // Verify Redis-backed daily cap returns 429 once Upstash counter exceeds cap
      process.env.UPSTASH_REDIS_REST_URL = "https://redis.example.upstash.io";
      process.env.UPSTASH_REDIS_REST_TOKEN = "test-redis-token";
      let dailyRedisCount = 0;
      vi.stubGlobal(
        "fetch",
        vi.fn(async (_url: unknown, init?: RequestInit) => {
          const ops = JSON.parse(String(init?.body ?? "[]")) as string[][];
          if (ops[0]?.[0] === "INCR") {
            const key = String(ops[0]?.[1] ?? "");
            if (key.includes("translate:daily") || key.includes("cap:tr:")) {
              dailyRedisCount += 1;
              return new Response(
                JSON.stringify([{ result: dailyRedisCount }, { result: 600 }]),
                { status: 200, headers: { "Content-Type": "application/json" } }
              );
            }
            return new Response(
              JSON.stringify([{ result: 1 }, { result: 600 }]),
              { status: 200, headers: { "Content-Type": "application/json" } }
            );
          }
          return new Response(JSON.stringify([{ result: 1 }]), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        })
      );

      expect((await makeTranslateReq("10.0.2.1")).status).toBe(200);
      expect((await makeTranslateReq("10.0.2.2")).status).toBe(200);
      const redisBlocked = await makeTranslateReq("10.0.2.3");
      expect(redisBlocked.status).toBe(429);
    } finally {
      vi.unstubAllGlobals();
      resetRateLimitStateForTests();
      if (prevCap === undefined) delete process.env.TRANSLATE_DAILY_CAP;
      else process.env.TRANSLATE_DAILY_CAP = prevCap;
      if (prevUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
      else process.env.UPSTASH_REDIS_REST_URL = prevUrl;
      if (prevToken === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
      else process.env.UPSTASH_REDIS_REST_TOKEN = prevToken;
    }
  });

  it("GET /api/prices validates parameters and returns live Nintendo eShop prices & ended sales with caching", async () => {
    const badRes = await pricesGet(
      new Request("http://localhost:3000/api/prices?usNsuid=invalid&extra=1")
    );
    expect(badRes.status).toBe(400);

    await setCachedJson(
      "fx:usd",
      {
        base: "USD",
        rates: { USD: 1, GBP: 0.8, JPY: 150 },
        updatedAt: "2026-11-30",
        cached: false,
        source: "live",
      },
      6
    );

    const mockFetch = vi.fn(async (input: unknown) => {
      const url = String(input);
      if (url.includes("country=US")) {
        return new Response(
          JSON.stringify({
            prices: [
              {
                title_id: 70010000018001,
                sales_status: "onsale",
                regular_price: { raw_value: "24.99" },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({
          prices: [
            {
              title_id: 70010000018002,
              sales_status: "onsale",
              regular_price: { raw_value: "22.49" },
              discount_price: { raw_value: "2.24" },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });
    vi.stubGlobal("fetch", mockFetch);

    try {
      const req = new Request(
        "http://localhost:3000/api/prices?gameId=9911&usNsuid=70010000018001&euNsuid=70010000018002"
      );
      const res1 = await pricesGet(req);
      expect(res1.status).toBe(200);
      const data1 = (await res1.json()) as {
        cached: boolean;
        offers: Array<{
          region: string;
          salesStatus: string;
          regularPrice: number | null;
          salePrice: number | null;
          priceUsdEquiv: number | null;
          discountPct: number;
        }>;
      };
      expect(data1.cached).toBe(false);
      expect(data1.offers).toHaveLength(2);
      const us = data1.offers.find((o) => o.region === "US")!;
      const eu = data1.offers.find((o) => o.region === "EU")!;
      expect(us.regularPrice).toBe(24.99);
      expect(us.salePrice).toBeNull();
      expect(us.discountPct).toBe(0);
      expect(eu.salePrice).toBe(2.24);
      expect(eu.discountPct).toBe(90);

      const res2 = await pricesGet(req);
      const data2 = (await res2.json()) as { cached: boolean; offers: unknown[] };
      expect(data2.cached).toBe(true);
      expect(data2.offers).toHaveLength(2);
      expect(mockFetch).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("paginates POST /api/discover across pages with zero duplicate game IDs", async () => {
    const fetchBrowsePage = async (page: number, ip: string, includeShelves: boolean) => {
      const res = await discoverPost(
        new Request("http://localhost:3000/api/discover", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
          body: JSON.stringify({
            filters: { consoleTarget: "switch1", mode: "balanced" },
            library: [],
            sortBy: "recommended",
            page,
            pageSize: 6,
            includeShelves,
          }),
        })
      );
      expect(res.status).toBe(200);
      return (await res.json()) as DiscoverResponse;
    };

    const [p1, p2, p3] = await Promise.all([
      fetchBrowsePage(1, "10.0.1.11", false),
      fetchBrowsePage(2, "10.0.1.12", false),
      fetchBrowsePage(3, "10.0.1.13", false),
    ]);
    expect(p1.shelves).toHaveLength(0);
    const browseIds = [...p1.browseResults, ...p2.browseResults, ...p3.browseResults].map(
      (r) => r.game.id
    );
    expect(browseIds.length).toBeGreaterThan(12);
    expect(new Set(browseIds).size).toBe(browseIds.length);

    const homeP1 = await fetchBrowsePage(1, "10.0.1.14", true);
    const homeP2 = await fetchBrowsePage(2, "10.0.1.15", true);
    const combinedHomeIds = [
      ...homeP1.shelves.flatMap((s) => s.picks.map((p) => p.game.id)),
      ...homeP1.browseResults.map((r) => r.game.id),
      ...homeP2.browseResults.map((r) => r.game.id),
    ];
    expect(new Set(combinedHomeIds).size).toBe(combinedHomeIds.length);
  });

  it("POST /api/games/fit validates payloads and computes personalized taste scores + skipped matches", async () => {
    const badRes = await gameFitPost(
      new Request("http://localhost:3000/api/games/fit", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.1.31" },
        body: JSON.stringify({ gameId: -1, library: [] }),
      })
    );
    expect(badRes.status).toBe(400);

    const target = fixtureCatalog[0];
    const partner = fixtureCatalog[1];
    const res = await gameFitPost(
      new Request("http://localhost:3000/api/games/fit", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.1.32" },
        body: JSON.stringify({
          gameId: target.id,
          library: [
            {
              gameId: partner.id,
              canonicalGameId: partner.canonicalGameId,
              title: partner.title,
              status: "loved",
            },
          ],
        }),
      })
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      scores: { tasteMatch: number };
      positiveCount: number;
      skippedCount: number;
    };
    expect(json.positiveCount).toBe(1);
    expect(json.skippedCount).toBe(0);
    expect(typeof json.scores.tasteMatch).toBe("number");
  });
});
