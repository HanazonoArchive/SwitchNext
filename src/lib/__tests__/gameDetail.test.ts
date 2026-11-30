import { describe, expect, it } from "vitest";
import { matchesDlcBaseTitle, normalizeGameTitle } from "@/lib/eshop/dlcLookup";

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
