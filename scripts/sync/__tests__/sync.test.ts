import { describe, expect, it } from "vitest";
import { classifyEditionType, deriveCanonicalGameId } from "../antiSlop";
import { mergeRawSources, scoreMergedCandidates } from "../enrichAndScore";
import { convertToUsd, extractProductCodeCore } from "../sources/eshop";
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
});
