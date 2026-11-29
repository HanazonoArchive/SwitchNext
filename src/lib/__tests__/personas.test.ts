import { describe, expect, it } from "vitest";
import { getSeedCatalog } from "./testCatalog";
import { fallbackPlanQuery } from "../deepseek";
import { applyDeterministicFilters } from "../retrieval";
import { rankCandidatesWithMMR } from "../scoring";
import type { DiscoverFilters, LibraryEntry } from "../types";

function makeFilters(overrides: Partial<DiscoverFilters> = {}): DiscoverFilters {
  return {
    consoleTarget: "switch1",
    mode: "balanced",
    hideSlop: true,
    originFilter: "modern_and_remasters",
    scaleFilter: "any",
    regionFilter: "ALL",
    requireEnglish: false,
    formatFilter: "any",
    requireDemo: false,
    hideCloud: true,
    excludeSameFranchise: false,
    onSaleOnly: false,
    maxPriceUsd: null,
    maxHours: null,
    minScore: null,
    genre: null,
    coopOnly: false,
    modelTier: "deepseek-flash",
    ...overrides,
  };
}

describe("Golden Switch Buyer Persona Suite", () => {
  const catalog = getSeedCatalog();

  it("Persona 1: Loved BOTW, wants open-world exploration beyond Zelda, excludes all Zelda editions", () => {
    const botw = catalog.find((g) => g.slug === "breath-of-the-wild")!;
    const lib: LibraryEntry[] = [
      {
        gameId: botw.id,
        canonicalGameId: botw.canonicalGameId,
        title: botw.title,
        status: "loved",
      },
    ];
    const plan = fallbackPlanQuery("open world like BOTW under 40h not Zelda");
    const filters = makeFilters({
      maxHours: plan.maxHours ?? null,
      excludeSameFranchise: Boolean(plan.excludeSameFranchise),
    });

    const { eligible, libraryGamesMap } = applyDeterministicFilters(
      catalog,
      lib,
      filters
    );
    const { ranked } = rankCandidatesWithMMR({
      catalogForIdf: catalog,
      candidates: eligible,
      library: lib,
      libraryGamesMap,
      filters,
      desiredTags: plan.desiredTags,
      topK: 12,
    });

    const titles = ranked.map((r) => r.game.title);
    // Canonical exclusion blocks both BOTW and BOTW Switch 2 Edition; excludeSameFranchise blocks TOTK
    expect(titles.some((t) => t.includes("Zelda"))).toBe(false);
    // Open-world / exploration games like Outer Wilds, Subnautica, No Man's Sky, or Dragon's Dogma should rank in top 8
    expect(
      ranked.slice(0, 8).some((r) =>
        ["Outer Wilds", "Subnautica", "No Man's Sky", "Dragon's Dogma: Dark Arisen", "Immortals Fenyx Rising"].includes(
          r.game.title
        )
      )
    ).toBe(true);
  });

  it("Persona 2: Switch 1 owner never sees Switch 2-exclusive listings", () => {
    const filters = makeFilters({ consoleTarget: "switch1" });
    const { eligible } = applyDeterministicFilters(catalog, [], filters);
    expect(eligible.every((g) => g.targetConsole !== "switch2")).toBe(true);
  });

  it("Persona 3: JP-exclusive import hunter needing English under $45", () => {
    const filters = makeFilters({
      regionFilter: "JP_EXCLUSIVE",
      requireEnglish: true,
      maxPriceUsd: 45,
      originFilter: "all",
    });
    const { eligible } = applyDeterministicFilters(catalog, [], filters);
    expect(eligible.length).toBeGreaterThanOrEqual(2);
    expect(eligible.every((g) => g.supportsEnglish && g.regionsAvailable.includes("JP"))).toBe(
      true
    );
  });

  it("Persona 4: Deal Hunter sees legitimate sales (Slay the Spire / Stardew / Dying Light) while slop is blocked", () => {
    const filters = makeFilters({
      mode: "on_sale",
      onSaleOnly: true,
      hideSlop: true,
    });
    const { eligible } = applyDeterministicFilters(catalog, [], filters);
    const slugs = eligible.map((g) => g.slug);
    expect(slugs).toContain("slay-the-spire");
    expect(slugs).toContain("stardew-valley");
    expect(slugs).not.toContain("3d-air-hockey-slop");
    expect(slugs).not.toContain("aery-journey-beyond-time-spam");
    expect(slugs).not.toContain("legend-of-zelda-breath-clone-slop");
  });

  it("Persona 5: Physical-only / Delisted collector finds Super Mario 3D All-Stars", () => {
    const filters = makeFilters({ formatFilter: "delisted" });
    const { eligible } = applyDeterministicFilters(catalog, [], filters);
    expect(eligible.some((g) => g.slug === "super-mario-3d-all-stars")).toBe(true);
  });

  it("Persona 6: Demo-first buyer finds Metroid Dread / Immortals / Dave the Diver without Cloud traps", () => {
    const filters = makeFilters({ requireDemo: true, hideCloud: true });
    const { eligible } = applyDeterministicFilters(catalog, [], filters);
    expect(eligible.every((g) => g.hasDemo && !g.isCloudVersion)).toBe(true);
    expect(eligible.some((g) => g.slug === "metroid-dread")).toBe(true);
    expect(eligible.some((g) => g.slug === "kingdom-hearts-cloud-version")).toBe(false);
  });
});
