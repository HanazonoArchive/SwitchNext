import { describe, expect, it } from "vitest";
import {
  buildLibraryVerdict,
  computeCollapsedDlcCount,
  formatTrackRecordHint,
} from "@/components/dossier/dossierFormatters";
import { matchesDlcBaseTitle, normalizeGameTitle } from "@/lib/eshop/dlcLookup";
import type { ScoreBreakdown } from "@/lib/types";

describe("matchesDlcBaseTitle", () => {
  const celeste = normalizeGameTitle("Celeste");

  it("accepts DLC listings that start with the base game title", () => {
    expect(
      matchesDlcBaseTitle(normalizeGameTitle("Celeste Farewell Pack"), celeste)
    ).toBe(true);
  });

  it("accepts a DLC marker before the base title", () => {
    expect(
      matchesDlcBaseTitle(normalizeGameTitle("【DLC】Celeste Soundtrack"), celeste)
    ).toBe(true);
    expect(
      matchesDlcBaseTitle(
        normalizeGameTitle("追加コンテンツ Celeste Soundtrack"),
        celeste
      )
    ).toBe(true);
  });

  it("rejects another game's DLC that only mentions the title later", () => {
    expect(
      matchesDlcBaseTitle(
        normalizeGameTitle(
          'Rift of the NecroDancer: Celeste - "Confronting Myself"'
        ),
        celeste
      )
    ).toBe(false);
  });

  it("rejects unrelated listings", () => {
    expect(
      matchesDlcBaseTitle(normalizeGameTitle("Celestial Garden Pack"), celeste)
    ).toBe(false);
  });
});

describe("formatTrackRecordHint", () => {
  it("does not mention zero Wikipedia readers when a publisher signal exists", () => {
    const hint = formatTrackRecordHint({
      wikiPageviews30d: 0,
      publisherLegitimacyEb: 0.9,
      criticCount: 18,
      userCount: 1716,
    });
    expect(hint).toBe("Based on publisher reputation");
    expect(hint).not.toContain("0 monthly");
  });
});

describe("computeCollapsedDlcCount", () => {
  it("keeps all DLC rows opened when they fit within Score Breakdown height", () => {
    expect(
      computeCollapsedDlcCount({
        rowHeights: [60, 60, 60, 60],
        staticChromeHeight: 140,
        targetHeight: 500,
      })
    ).toBeNull();
  });

  it("caps visible DLC rows when all rows exceed Score Breakdown height", () => {
    expect(
      computeCollapsedDlcCount({
        rowHeights: [60, 60, 60, 60, 60, 60, 60],
        staticChromeHeight: 140,
        targetHeight: 400,
      })
    ).toBe(3);
  });

  it("never collapses a single DLC item", () => {
    expect(
      computeCollapsedDlcCount({
        rowHeights: [120],
        staticChromeHeight: 140,
        targetHeight: 200,
      })
    ).toBeNull();
  });
});

describe("buildLibraryVerdict", () => {
  const baseScores: ScoreBreakdown = {
    composite: 84,
    quality: 87,
    tasteMatch: 75,
    graphMatch: 60,
    hiddenGem: 50,
    dealValue: 40,
    craftLegitimacy: 90,
    matchedPulledBy: ["Hollow Knight"],
    matchedTags: ["platformer", "metroidvania"],
  };

  it("prompts empty libraries to mark Loved, Own It, or Skip games", () => {
    const text = buildLibraryVerdict({
      game: { effectiveQualityScore: 87, criticCount: 20, userCount: 500 },
      scores: baseScores,
      libraryCount: 0,
      positiveCount: 0,
      skippedCount: 0,
    });
    expect(text).toContain("your library is empty");
  });

  it("explains when a game fits strongly based on loved/owned titles", () => {
    const text = buildLibraryVerdict({
      game: { effectiveQualityScore: 87, criticCount: 20, userCount: 500 },
      scores: { ...baseScores, tasteMatch: 82 },
      libraryCount: 3,
      positiveCount: 3,
      skippedCount: 0,
    });
    expect(text).toContain("something you'll enjoy");
    expect(text).toContain("Hollow Knight");
    expect(text).toContain("82% match");
  });

  it("explains when a game sits outside the user's library taste or resembles skipped games", () => {
    const text = buildLibraryVerdict({
      game: { effectiveQualityScore: 76, criticCount: 12, userCount: 150 },
      scores: { ...baseScores, tasteMatch: 18, matchedPulledBy: [], matchedTags: [] },
      libraryCount: 4,
      positiveCount: 2,
      skippedCount: 2,
      dislikedMatchTitles: ["Random Arena Shooter"],
    });
    expect(text).toContain("Outside your taste based on your library");
    expect(text).toContain("Random Arena Shooter");
  });

  it("reflects existing library status immediately when already Loved, Owned, or Skipped", () => {
    expect(
      buildLibraryVerdict({
        game: { effectiveQualityScore: 87, criticCount: 20, userCount: 500 },
        scores: baseScores,
        libraryCount: 1,
        positiveCount: 0,
        skippedCount: 0,
        libraryStatus: "loved",
      })
    ).toContain("In your library as Loved");
  });
});
