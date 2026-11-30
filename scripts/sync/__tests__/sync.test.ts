import { describe, expect, it, vi } from "vitest";
import { classifyEditionType, deriveCanonicalGameId } from "../antiSlop";
import { getEuRecentDateWindow, getReleaseYearCeiling } from "../dateBounds";
import { computeStaleGameIds, isHealthyFullSyncRun } from "../dbUpsert";
import { mergeRawSources, scoreMergedCandidates } from "../enrichAndScore";
import {
  backfillMissingPricesFromNintendoApi,
  convertToUsd,
  extractProductCodeCore,
  fetchLiveNintendoPrices,
  type NormalizedEshopItem,
} from "../sources/fx";
import { buildEuRecentSolrFq, convertEuSolrDoc } from "../sources/eshopEu";
import {
  convertJpRow,
  fetchJpEshopCatalog,
  JP_HARDWARE_SWITCH1,
  JP_HARDWARE_SWITCH2,
  mapJpGenresToEnglish,
} from "../sources/eshopJp";
import { compareUsCatalogGames } from "../sources/eshopUs";
import { parseWikipediaTemplates } from "../sources/wiki";

describe("Ingestion, Deduplication & Anti-Slop Sync Tests", () => {
  it("groups base games, deluxe editions, and Switch 2 editions under one canonicalGameId", () => {
    const base = deriveCanonicalGameId({
      title: "The Legend of Zelda: Breath of the Wild",
      applicationId: "01007ef00011e000",
    });
    const sw2 = deriveCanonicalGameId({
      title: "The Legend of Zelda: Breath of the Wild – Nintendo Switch 2 Edition",
      applicationId: "01007ef00011e001",
    });
    expect(base).toBe(sw2);
    expect(classifyEditionType("The Legend of Zelda: Breath of the Wild – Nintendo Switch 2 Edition")).toBe(
      "switch2_edition"
    );
    expect(classifyEditionType("Dying Light: Platinum Edition")).toBe("deluxe_bundle");
    expect(classifyEditionType("Barbie Expansion Pack", true)).toBe("dlc");
  });

  it("extracts Switch product code cores and converts JPY/GBP/EUR prices to USD", () => {
    expect(extractProductCodeCore("HACPACPGA")).toBe("ACPG");
    const fx = { USD: 1, EUR: 0.92, GBP: 0.79, JPY: 150 };
    expect(convertToUsd(4500, "JPY", fx)).toBe(30);
    expect(convertToUsd(15.8, "GBP", fx)).toBe(20);
  });

  it("merges cross-region JP/US/EU eShop data with Wikidata EN<->JA mapping and preserves exclusives", () => {
    const wikiIndex = new Map([
      [
        "stardew valley",
        {
          qid: "Q21480406",
          enSlug: "Stardew_Valley",
          jaTitle: "スターデューバレー",
          hasPhysical: true,
        },
      ],
    ]);

    const merged = mergeRawSources({
      igdbGames: [],
      timeToBeats: new Map(),
      wikiIndex,
      eshopItems: [
        {
          region: "US",
          title: "Stardew Valley",
          masterTitle: "Stardew Valley",
          nsuid: "70010000001801",
          productCode: null,
          productCodeCore: null,
          applicationId: null,
          publisher: "ConcernedApe",
          genres: ["Simulation", "Indie"],
          supportedLanguages: ["en"],
          supportsEnglish: true,
          hasDemo: false,
          hasPhysical: false,
          digitalVersion: true,
          isDelisted: false,
          isDlc: false,
          isSwitch2: false,
          hasSwitch2Upgrade: false,
          ns2CompatibilityCode: 1,
          releaseYear: 2017,
          popularityRank: null,
          currency: "USD",
          regularPrice: 14.99,
          salePrice: 11.99,
          priceUsdEquiv: 11.99,
          discountPct: 20,
          eshopUrl: "https://www.nintendo.com/us/store/products/stardew-valley-switch/",
          coverUrl: null,
          excerpt: "Farm life RPG",
        },
        {
          region: "JP",
          title: "スターデューバレー",
          masterTitle: "スターデューバレー",
          nsuid: "70010000001803",
          productCode: "ACPG",
          productCodeCore: "ACPG",
          applicationId: null,
          publisher: "ConcernedApe",
          genres: [],
          supportedLanguages: ["ja", "en_us"],
          supportsEnglish: true,
          hasDemo: false,
          hasPhysical: false,
          digitalVersion: true,
          isDelisted: false,
          isDlc: false,
          isSwitch2: false,
          hasSwitch2Upgrade: false,
          ns2CompatibilityCode: null,
          releaseYear: 2018,
          popularityRank: null,
          currency: "JPY",
          regularPrice: 1480,
          salePrice: null,
          priceUsdEquiv: 9.87,
          discountPct: 0,
          eshopUrl: "https://store-jp.nintendo.com/item/software/D70010000001803",
          coverUrl: null,
          excerpt: null,
        },
      ],
    });

    expect(merged).toHaveLength(1);
    expect(merged[0].regionsAvailable).toEqual(["US", "JP"]);
    const { games } = scoreMergedCandidates(merged);
    expect(games[0].offers).toHaveLength(2);
    expect(games[0].lowestPriceUsdEquiv).toBe(9.87);
  });

  it("extracts Metacritic, Famitsu, release year, genres, and modes from Wikipedia wikitext without IGDB", () => {
    const sampleWikitext = `
{{Infobox video game
| released = {{Video game release|WW|March 3, 2017}}
| genre = [[Action-adventure game|Action-adventure]]
| modes = [[Single-player video game|Single-player]]
}}
{{Video game reviews
| MC = NS: 97/100{{efn|Based on 109 reviews}}
| Fam = 10/10, 10/10, 10/10, 10/10
}}`;
    const parsed = parseWikipediaTemplates(sampleWikitext);
    expect(parsed.criticScore).toBe(97);
    expect(parsed.criticCount).toBe(109);
    expect(parsed.firstReleaseYear).toBe(2017);
    expect(parsed.genres).toContain("Action-adventure");
    expect(parsed.gameModes).toContain("Single player");

    const famOnly = parseWikipediaTemplates(`
{{Video game reviews
| Fam = 9/10, 9/10, 9/10, 9/10
}}`);
    expect(famOnly.criticScore).toBe(90);
    expect(famOnly.criticCount).toBe(15);
  });

  it("links US, EU (applicationId + productCode), and katakana JP listings into one record regardless of arrival order", () => {
    const baseItem = {
      nsuid: "70010000128890",
      productCode: null,
      productCodeCore: null,
      applicationId: null,
      publisher: "No More Robots",
      genres: ["Puzzle"],
      supportedLanguages: ["en"],
      supportsEnglish: true,
      hasDemo: false,
      hasPhysical: false,
      digitalVersion: true,
      isDelisted: false,
      isDlc: false,
      isSwitch2: false,
      hasSwitch2Upgrade: false,
      ns2CompatibilityCode: null,
      releaseYear: 2026,
      popularityRank: null,
      currency: "USD",
      regularPrice: 14.99,
      salePrice: null,
      priceUsdEquiv: 14.99,
      discountPct: 0,
      eshopUrl: null,
      coverUrl: null,
      excerpt: "Puzzle repair shop",
    };

    const usItem = { ...baseItem, region: "US" as const, title: "Piece by Piece", masterTitle: "Piece by Piece" };
    const euItem = {
      ...baseItem,
      region: "EU" as const,
      title: "Piece by Piece",
      masterTitle: "Piece by Piece",
      productCode: "HACPBWMRA",
      productCodeCore: "BWMR",
      applicationId: "0100c1e028c1c000",
      currency: "GBP",
    };
    const jpItem = {
      ...baseItem,
      region: "JP" as const,
      title: "ピースバイピース",
      masterTitle: "ピースバイピース",
      nsuid: "70010000128891",
      productCode: "BWMRA",
      productCodeCore: "BWMR",
      currency: "JPY",
      regularPrice: 1800,
      priceUsdEquiv: 11.84,
      supportedLanguages: ["ja", "en_us"],
    };

    const mergedForward = mergeRawSources({
      igdbGames: [],
      timeToBeats: new Map(),
      wikiIndex: new Map(),
      eshopItems: [usItem, euItem, jpItem],
    });
    expect(mergedForward).toHaveLength(1);
    expect(mergedForward[0].regionsAvailable).toEqual(["US", "EU", "JP"]);
    expect(mergedForward[0].applicationId).toBe("0100c1e028c1c000");

    const mergedReverse = mergeRawSources({
      igdbGames: [],
      timeToBeats: new Map(),
      wikiIndex: new Map(),
      eshopItems: [jpItem, euItem, usItem],
    });
    expect(mergedReverse).toHaveLength(1);
    expect(mergedReverse[0].regionsAvailable).toEqual(["JP", "EU", "US"]);
  });

  it("links EU and JP items sharing applicationId even when productCodeCore is absent", () => {
    expect(extractProductCodeCore("BEEPABCD1")).toBe("ABCD");

    const merged = mergeRawSources({
      igdbGames: [],
      timeToBeats: new Map(),
      wikiIndex: new Map(),
      eshopItems: [
        {
          region: "EU",
          title: "Temtem: Swarm",
          masterTitle: "Temtem: Swarm",
          nsuid: "70010000098315",
          productCode: null,
          productCodeCore: null,
          applicationId: "01004230239a2000",
          publisher: "CremaGames",
          genres: ["Action"],
          supportedLanguages: ["en"],
          supportsEnglish: true,
          hasDemo: false,
          hasPhysical: false,
          digitalVersion: true,
          isDelisted: false,
          isDlc: false,
          isSwitch2: false,
          hasSwitch2Upgrade: false,
          ns2CompatibilityCode: null,
          releaseYear: 2027,
          popularityRank: null,
          currency: "GBP",
          regularPrice: 9.99,
          salePrice: null,
          priceUsdEquiv: 12.65,
          discountPct: 0,
          eshopUrl: null,
          coverUrl: null,
          excerpt: "Arena survival",
        },
        {
          region: "JP",
          title: "テムテム：スウォーム",
          masterTitle: "テムテム：スウォーム",
          nsuid: "70010000098316",
          productCode: null,
          productCodeCore: null,
          applicationId: "01004230239a2000",
          publisher: "CremaGames",
          genres: [],
          supportedLanguages: ["ja", "en_us"],
          supportsEnglish: true,
          hasDemo: false,
          hasPhysical: false,
          digitalVersion: true,
          isDelisted: false,
          isDlc: false,
          isSwitch2: false,
          hasSwitch2Upgrade: false,
          ns2CompatibilityCode: null,
          releaseYear: 2027,
          popularityRank: null,
          currency: "JPY",
          regularPrice: 1200,
          salePrice: null,
          priceUsdEquiv: 7.89,
          discountPct: 0,
          eshopUrl: null,
          coverUrl: null,
          excerpt: null,
        },
      ],
    });
    expect(merged).toHaveLength(1);
    expect(merged[0].regionsAvailable).toEqual(["EU", "JP"]);
  });

  it("never merges two distinct games that only share publisher and release year", () => {
    const merged = mergeRawSources({
      igdbGames: [],
      timeToBeats: new Map(),
      wikiIndex: new Map(),
      eshopItems: [
        {
          region: "US",
          title: "Dungeon Cards One",
          masterTitle: "Dungeon Cards One",
          nsuid: "70010000100001",
          productCode: null,
          productCodeCore: null,
          applicationId: null,
          publisher: "Same Indie Publisher",
          genres: ["Puzzle"],
          supportedLanguages: ["en"],
          supportsEnglish: true,
          hasDemo: false,
          hasPhysical: false,
          digitalVersion: true,
          isDelisted: false,
          isDlc: false,
          isSwitch2: false,
          hasSwitch2Upgrade: false,
          ns2CompatibilityCode: null,
          releaseYear: 2026,
          popularityRank: null,
          currency: "USD",
          regularPrice: 9.99,
          salePrice: null,
          priceUsdEquiv: 9.99,
          discountPct: 0,
          eshopUrl: null,
          coverUrl: "https://assets.example.com/game-one-abcdef1234.jpg",
          excerpt: "First game",
        },
        {
          region: "JP",
          title: "まったく別のパズル",
          masterTitle: "まったく別のパズル",
          nsuid: "70010000100002",
          productCode: "ZZZ1A",
          productCodeCore: "ZZZ1",
          applicationId: null,
          publisher: "Same Indie Publisher",
          genres: [],
          supportedLanguages: ["ja", "en_us"],
          supportsEnglish: true,
          hasDemo: false,
          hasPhysical: false,
          digitalVersion: true,
          isDelisted: false,
          isDlc: false,
          isSwitch2: false,
          hasSwitch2Upgrade: false,
          ns2CompatibilityCode: null,
          releaseYear: 2026,
          popularityRank: null,
          currency: "JPY",
          regularPrice: 1200,
          salePrice: null,
          priceUsdEquiv: 7.89,
          discountPct: 0,
          eshopUrl: null,
          coverUrl: "https://img-eshop.cdn.nintendo.net/i/other9876543210.jpg",
          excerpt: "Different game",
        },
      ],
    });
    expect(merged).toHaveLength(2);
    expect(merged.map((m) => m.regionsAvailable)).toEqual([["US"], ["JP"]]);
  });

  it("advances EU query window and release year ceiling dynamically across future years", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2028-06-15T12:00:00Z"));
      expect(getReleaseYearCeiling()).toBe(2030);
      expect(getEuRecentDateWindow()).toEqual({
        fromIso: "2026-06-15T00:00:00Z",
        toIso: "2029-06-15T23:59:59Z",
      });
      expect(buildEuRecentSolrFq()).toContain(
        "dates_released_dts:[2026-06-15T00:00:00Z TO 2029-06-15T23:59:59Z]"
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("flags stale unmerged slugs after healthy runs while aborting if any region fails or drops sharply", () => {
    const existingRows = [
      { id: 1, slug: "piece-by-piece", isStale: false },
      { id: 2, slug: "ピースバイピース", isStale: false },
      { id: 3, slug: "already-stale-slug", isStale: true },
    ];
    const producedSlugs = new Set(["piece-by-piece"]);
    const previous = { US: 5000, EU: 4000, JP: 1000 };

    // Healthy full run -> marks unmerged duplicate id=2 stale, skips already-stale id=3
    expect(
      computeStaleGameIds({
        existingRows,
        producedSlugs,
        currentRegionCounts: { US: 4800, EU: 3900, JP: 950 },
        previousRegionCounts: previous,
      })
    ).toEqual([2]);

    // Regional outage (JP=0) -> flags nothing
    expect(
      computeStaleGameIds({
        existingRows,
        producedSlugs,
        currentRegionCounts: { US: 5000, EU: 4000, JP: 0 },
        previousRegionCounts: previous,
      })
    ).toEqual([]);

    // Severe regional drop (<50% of previous EU) -> flags nothing
    expect(
      isHealthyFullSyncRun({ US: 5000, EU: 1200, JP: 1000 }, previous)
    ).toBe(false);
    expect(
      computeStaleGameIds({
        existingRows,
        producedSlugs,
        currentRegionCounts: { US: 5000, EU: 1200, JP: 1000 },
        previousRegionCounts: previous,
      })
    ).toEqual([]);
  });

  it("maps Japanese eShop genres to English tags and drops untranslated noise labels", () => {
    expect(
      mapJpGenresToEnglish(
        ["パズル", "ロールプレイング", "その他"],
        ["ドット絵", "落下に注意"]
      )
    ).toEqual(["Puzzle", "Role-Playing", "Pixel Graphics"]);
  });

  it("prioritizes >= $4.99 games and applies a deterministic alphabetical title tie-break in US sort", () => {
    const cheap = {
      platform: "Nintendo Switch",
      releaseDateDisplay: "2026-03-01T00:00:00.000Z",
      msrp: 1.99,
      description: "Budget title",
      title: "Alpha Budget",
    };
    const priced = {
      platform: "Nintendo Switch",
      releaseDateDisplay: "2026-03-01T00:00:00.000Z",
      msrp: 19.99,
      description: "Full indie",
      title: "Zeta Full Game",
    };
    const sameTierA = {
      platform: "Nintendo Switch",
      releaseDateDisplay: "2026-03-01T00:00:00.000Z",
      msrp: 19.99,
      description: "Alpha game",
      title: "Alpha Full Game",
    };
    expect([cheap, priced, sameTierA].sort(compareUsCatalogGames).map((g) => g.title)).toEqual([
      "Alpha Full Game",
      "Zeta Full Game",
      "Alpha Budget",
    ]);
  });

  it("extracts both Switch 1 (HAC) and Switch 2 (BEE) product codes and flags 05_BEE JP rows as Switch 2", () => {
    expect(extractProductCodeCore("HACPACPGA")).toBe("ACPG");
    expect(extractProductCodeCore("HAC-P-AURQA")).toBe("AURQ");
    expect(extractProductCodeCore("BEEYAAVBA")).toBe("AAVB");
    expect(extractProductCodeCore("BEE-P-AB95A")).toBe("AB95");

    const fx = { USD: 1, EUR: 0.92, GBP: 0.79, JPY: 150 };
    const sw2Item = convertJpRow(
      {
        id: "70010000123954",
        nsuid: "70010000123954",
        title: "Switch 2 Exclusive Test",
        icode: "AB95A",
        hard: JP_HARDWARE_SWITCH2,
        sform: "BEE_DOWNLOADABLE",
        sdate: "2026.11.01",
        price: 7900,
        current_price: 7900,
        lang: ["ja"],
      },
      fx
    );
    expect(sw2Item.isSwitch2).toBe(true);
    expect(sw2Item.productCodeCore).toBe("AB95");

    const sw1Item = convertJpRow(
      {
        id: "70010000123955",
        nsuid: "70010000123955",
        title: "Switch 1 Test",
        icode: "BWMRA",
        hard: JP_HARDWARE_SWITCH1,
        sform: "PKG",
        sdate: "2026.11.01",
        price: 3900,
        current_price: 3900,
        lang: ["ja", "en_US"],
      },
      fx
    );
    expect(sw1Item.isSwitch2).toBe(false);
    expect(sw1Item.hasPhysical).toBe(true);
    expect(sw1Item.productCodeCore).toBe("BWMR");
  });

  it("queries Switch 1 multi-pass sorts (dl_soft, onsale, sodate) and Switch 2 (05_BEE) in fetchJpEshopCatalog", async () => {
    const requestedUrls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: unknown) => {
        const url = String(input);
        requestedUrls.push(url);
        const isSw2 = url.includes("05_BEE");
        const isOnsale = url.includes("onsale");
        const isSodate = url.includes("sodate");
        const nsuid = isSw2
          ? "70010000900002"
          : isOnsale
            ? "70010000900003"
            : isSodate
              ? "70010000900004"
              : "70010000900001";
        return new Response(
          JSON.stringify({
            result: {
              items: [
                {
                  id: nsuid,
                  nsuid,
                  title: isSw2 ? "JP SW2 Game" : `JP SW1 ${nsuid}`,
                  icode: isSw2 ? "AAVBA" : "BWMRA",
                  hard: isSw2 ? "05_BEE" : "1_HAC",
                  sctg: "dl_soft",
                  lang: ["ja", "en_US"],
                  price: 3000,
                  current_price: 3000,
                  sdate: "2026.11.01",
                },
              ],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      })
    );

    try {
      const items = await fetchJpEshopCatalog(
        { USD: 1, EUR: 0.92, GBP: 0.79, JPY: 150 },
        2500
      );
      expect(items.length).toBeGreaterThanOrEqual(4);
      expect(items.some((i) => i.isSwitch2)).toBe(true);
      expect(requestedUrls.some((u) => u.includes("opt_sctg%5B%5D=dl_soft"))).toBe(true);
      expect(requestedUrls.some((u) => u.includes("opt_ssitu%5B%5D=onsale"))).toBe(true);
      expect(requestedUrls.some((u) => u.includes("sodate%20desc"))).toBe(true);
      expect(requestedUrls.some((u) => u.includes("05_BEE"))).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("treats priced EU hybrid listings as onsale digital and truly unpriced retail-only EU docs as delisted", () => {
    const fx = { USD: 1, EUR: 0.92, GBP: 0.79, JPY: 152 };

    const activeHybrid = convertEuSolrDoc(
      {
        fs_id: "p5s",
        title: "Persona 5 Strikers",
        digital_version_b: false,
        physical_version_b: true,
        eshop_removed_b: false,
        price_regular_f: 54.99,
        price_lowest_f: 16.49,
        price_has_discount_b: true,
        price_discount_percentage_f: 70,
      },
      fx
    );
    expect(activeHybrid.isDelisted).toBe(false);
    expect(activeHybrid.digitalVersion).toBe(true);
    expect(activeHybrid.discountPct).toBe(70);
    expect(activeHybrid.priceUsdEquiv).toBe(20.87);

    const physicalOnlyCartridge = convertEuSolrDoc(
      {
        fs_id: "rfa",
        title: "Ring Fit Adventure",
        digital_version_b: false,
        physical_version_b: true,
        eshop_removed_b: false,
        price_lowest_f: -1,
        price_discount_percentage_f: 0,
      },
      fx
    );
    expect(physicalOnlyCartridge.isDelisted).toBe(true);
    expect(physicalOnlyCartridge.digitalVersion).toBe(false);
    expect(physicalOnlyCartridge.priceUsdEquiv).toBeNull();
    expect(physicalOnlyCartridge.discountPct).toBe(0);
  });

  it("excludes delisted regional offers and clears delisted flags when another region is onsale", () => {
    const base: Omit<
      NormalizedEshopItem,
      | "region"
      | "isDelisted"
      | "digitalVersion"
      | "regularPrice"
      | "salePrice"
      | "priceUsdEquiv"
      | "discountPct"
    > = {
      title: "Mixed Region Title",
      masterTitle: "Mixed Region Title",
      nsuid: "70010000012345",
      productCode: "HACPMIXED",
      productCodeCore: "MIXE",
      applicationId: "0100111122223000",
      publisher: "Test Publisher",
      genres: ["Action"],
      supportedLanguages: ["en"],
      supportsEnglish: true,
      hasDemo: false,
      hasPhysical: true,
      isDlc: false,
      isSwitch2: false,
      hasSwitch2Upgrade: false,
      ns2CompatibilityCode: null,
      releaseYear: 2024,
      popularityRank: null,
      currency: "USD",
      eshopUrl: "https://www.nintendo.com/us/store/products/mixed-region-title",
      coverUrl: null,
      excerpt: "Action adventure",
    };

    const merged = mergeRawSources({
      igdbGames: [],
      timeToBeats: new Map(),
      wikiIndex: new Map(),
      eshopItems: [
        {
          ...base,
          region: "EU",
          currency: "GBP",
          isDelisted: true,
          digitalVersion: false,
          regularPrice: 17.99,
          salePrice: 3.59,
          priceUsdEquiv: 4.54,
          discountPct: 80,
        },
        {
          ...base,
          region: "US",
          currency: "USD",
          isDelisted: false,
          digitalVersion: true,
          regularPrice: 19.99,
          salePrice: null,
          priceUsdEquiv: 19.99,
          discountPct: 0,
        },
      ],
    });

    expect(merged).toHaveLength(1);
    expect(merged[0].isDelisted).toBe(false);
    expect(merged[0].physicalOnly).toBe(false);
    expect(merged[0].lowestPriceUsdEquiv).toBe(19.99);
    expect(merged[0].lowestSaleUsdEquiv).toBeNull();
    expect(merged[0].bestDiscountPct).toBe(0);
  });

  it("backfills missing prices and termination/cartridge states via ec.nintendo.com price API", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            prices: [
              {
                title_id: 70010000050255,
                sales_status: "onsale",
                regular_price: { raw_value: "19.99" },
                discount_price: { raw_value: "9.99" },
              },
              {
                title_id: 70010000034325,
                sales_status: "sales_termination",
              },
              {
                title_id: 70010000004566,
                sales_status: "not_found",
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
    );

    const makeItem = (
      nsuid: string,
      hasPhysical = false
    ): NormalizedEshopItem => ({
      region: "US",
      title: `Game ${nsuid}`,
      masterTitle: `Game ${nsuid}`,
      nsuid,
      productCode: null,
      productCodeCore: null,
      applicationId: null,
      publisher: "Pub",
      genres: ["Action"],
      supportedLanguages: ["en"],
      supportsEnglish: true,
      hasDemo: false,
      hasPhysical,
      digitalVersion: true,
      isDelisted: false,
      isDlc: false,
      isSwitch2: false,
      hasSwitch2Upgrade: false,
      ns2CompatibilityCode: null,
      releaseYear: 2024,
      popularityRank: null,
      currency: "USD",
      regularPrice: null,
      salePrice: null,
      priceUsdEquiv: null,
      discountPct: 0,
      eshopUrl: null,
      coverUrl: null,
      excerpt: null,
    });

    const items = [
      {
        ...makeItem("70010000050255"),
        regularPrice: 24.99,
        salePrice: 2.49,
        priceUsdEquiv: 2.49,
        discountPct: 90,
      },
      makeItem("70010000034325"),
      makeItem("70010000004566", true),
    ];

    try {
      await backfillMissingPricesFromNintendoApi({
        items,
        country: "US",
        lang: "en",
        currency: "USD",
        fx: { USD: 1, EUR: 0.92, GBP: 0.79, JPY: 152 },
        markNotFoundPhysicalAsDelisted: true,
        includeDelistedTargets: true,
        verifyAllWithNsuid: true,
      });

      expect(items[0].priceUsdEquiv).toBe(9.99);
      expect(items[0].discountPct).toBe(50);
      expect(items[0].isDelisted).toBe(false);

      expect(items[1].isDelisted).toBe(true);
      expect(items[1].priceUsdEquiv).toBeNull();
      expect(items[1].discountPct).toBe(0);

      expect(items[2].isDelisted).toBe(true);
      expect(items[2].digitalVersion).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("aborts further ec.nintendo.com price batches immediately on HTTP 403 throttling", async () => {
    const fetchMock = vi.fn(async () => new Response("Access Denied", { status: 403 }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const ids = Array.from({ length: 120 }, (_, i) => String(70010000000001 + i));
      const res = await fetchLiveNintendoPrices("US", "en", ids, {
        concurrency: 1,
      });
      expect(res.size).toBe(0);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
