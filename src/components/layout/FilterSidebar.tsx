"use client";

import { useState, type RefObject } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import {
  DEFAULT_FILTERS,
  DEFAULT_GENRES,
} from "@/lib/storage/catalogConstants";
import type { ConsoleTarget, DiscoverFilters } from "@/lib/types";
import { StyledMultiGenreSelect } from "../controls/MultiGenreSelect";
import { StyledCheckbox } from "../controls/StyledCheckbox";
import { StyledNumberInput } from "../controls/StyledNumberInput";
import { StyledSelect } from "../controls/StyledSelect";
import { OverlayScrollArea } from "../OverlayScroll";

export function FilterSidebar({
  sidebarWrapRef,
  closingSidebar,
  filters,
  availableGenres,
  onUpdateFilters,
  onResetAll,
}: {
  sidebarWrapRef: RefObject<HTMLDivElement | null>;
  closingSidebar: boolean;
  filters: DiscoverFilters;
  availableGenres?: string[];
  onUpdateFilters: (updater: (prev: DiscoverFilters) => DiscoverFilters) => void;
  onResetAll: () => void;
}) {
  const [advancedOpen, setAdvancedOpen] = useState(true);

  const activeAdvancedCount = [
    filters.hideSlop !== DEFAULT_FILTERS.hideSlop,
    filters.originFilter !== DEFAULT_FILTERS.originFilter,
    filters.scaleFilter !== DEFAULT_FILTERS.scaleFilter,
    filters.formatFilter !== DEFAULT_FILTERS.formatFilter,
    filters.requireDemo !== DEFAULT_FILTERS.requireDemo,
    filters.hideCloud !== DEFAULT_FILTERS.hideCloud,
    filters.excludeSameFranchise !== DEFAULT_FILTERS.excludeSameFranchise,
    filters.coopOnly !== DEFAULT_FILTERS.coopOnly,
  ].filter(Boolean).length;

  return (
    <div
      ref={sidebarWrapRef}
      className={`w-full lg:w-64 shrink-0 overflow-hidden lg:h-full ${
        closingSidebar ? "pointer-events-none" : ""
      }`}
    >
      <aside className="w-full lg:w-64 lg:h-full border-b lg:border-b-0 lg:border-r border-[#252a34] bg-[#0e1014]">
        <OverlayScrollArea
          className="lg:h-full"
          scrollClassName="p-4 space-y-5 text-xs"
        >
          <div className="space-y-2">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#68707d]">
              Console Hardware
            </div>
            <div className="grid grid-cols-2 gap-1 bg-[#15181e] rounded p-1 font-mono text-[11px]">
              {(["switch1", "switch2"] as ConsoleTarget[]).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() =>
                    onUpdateFilters((f) => ({ ...f, consoleTarget: c }))
                  }
                  className={`py-1.5 rounded-xs transition-colors ${
                    filters.consoleTarget === c
                      ? "bg-[#c94a43] text-white font-medium"
                      : "text-[#9ba3b0] hover:text-[#edeff2]"
                  }`}
                >
                  {c === "switch1" ? "Switch 1" : "Switch 2"}
                </button>
              ))}
            </div>
          </div>

          <hr className="border-[#252a34]" />

          <StyledMultiGenreSelect
            label="Genres"
            options={
              availableGenres && availableGenres.length > 0
                ? availableGenres
                : DEFAULT_GENRES
            }
            selected={
              filters.genres && filters.genres.length > 0
                ? filters.genres
                : filters.genre
                  ? [filters.genre]
                  : []
            }
            onChange={(nextGenres) =>
              onUpdateFilters((f) => ({
                ...f,
                genres: nextGenres,
                genre: nextGenres[0] ?? null,
              }))
            }
          />

          <hr className="border-[#252a34]" />

          <div className="space-y-2.5">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#68707d]">
              Region & Language
            </div>
            <StyledSelect
              value={filters.regionFilter}
              onChange={(v) =>
                onUpdateFilters((f) => ({
                  ...f,
                  regionFilter: v as DiscoverFilters["regionFilter"],
                }))
              }
              options={[
                { value: "ALL", label: "All Regions (Global)" },
                { value: "US_EU", label: "Western eShop (US + EU)" },
                { value: "US", label: "US eShop / Retail" },
                { value: "EU", label: "EU eShop" },
                { value: "JP", label: "JP eShop" },
                { value: "JP_EXCLUSIVE", label: "JP-Exclusive Only" },
              ]}
            />
            <StyledCheckbox
              label="English Supported"
              checked={filters.requireEnglish}
              onChange={(v) =>
                onUpdateFilters((f) => ({ ...f, requireEnglish: v }))
              }
            />
          </div>

          <hr className="border-[#252a34]" />

          <div className="space-y-3">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#68707d]">
              Budget, Playtime & Score
            </div>
            <StyledCheckbox
              label="On Sale Only"
              checked={filters.onSaleOnly}
              onChange={(v) =>
                onUpdateFilters((f) => ({ ...f, onSaleOnly: v }))
              }
            />
            <StyledNumberInput
              label="Max Price (USD)"
              value={filters.maxPriceUsd}
              prefix="$"
              min={5}
              max={100}
              step={5}
              placeholder="Any"
              onChange={(v) =>
                onUpdateFilters((f) => ({ ...f, maxPriceUsd: v }))
              }
            />
            <StyledNumberInput
              label="Max Playtime"
              value={filters.maxHours}
              suffix="h"
              min={5}
              max={120}
              step={5}
              placeholder="Any"
              onChange={(v) => onUpdateFilters((f) => ({ ...f, maxHours: v }))}
            />
            <StyledNumberInput
              label="Min Quality Score"
              value={filters.minScore}
              min={50}
              max={95}
              step={5}
              placeholder="Any"
              onChange={(v) => onUpdateFilters((f) => ({ ...f, minScore: v }))}
            />
            <p className="text-[11px] text-[#68707d] -mt-1.5 leading-snug">
              When set, hides unrated titles without critic or player reviews.
            </p>
          </div>

          <hr className="border-[#252a34]" />

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => setAdvancedOpen((prev) => !prev)}
              aria-expanded={advancedOpen}
              className="w-full flex items-center justify-between gap-2 py-1 text-[11px] font-mono uppercase tracking-wider text-[#8e96a4] hover:text-[#edeff2] transition-colors"
            >
              <span className="inline-flex items-center gap-1.5">
                Advanced Filter
                {activeAdvancedCount > 0 && (
                  <span className="text-[#9ba3b0] tabular-nums">
                    {activeAdvancedCount}
                  </span>
                )}
              </span>
              {advancedOpen ? (
                <ChevronDown className="w-3.5 h-3.5 text-[#68707d]" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[#68707d]" />
              )}
            </button>

            {advancedOpen && (
              <div className="space-y-3 pt-1">
                <div className="space-y-2.5">
                  <div className="text-[10.5px] font-mono uppercase tracking-wider text-[#68707d]">
                    Release & Quality
                  </div>
                  <StyledCheckbox
                    label="Hide AI games"
                    checked={filters.hideSlop}
                    onChange={(v) =>
                      onUpdateFilters((f) => ({ ...f, hideSlop: v }))
                    }
                  />
                  <StyledSelect
                    label="Release Type"
                    value={filters.originFilter}
                    onChange={(v) =>
                      onUpdateFilters((f) => ({
                        ...f,
                        originFilter: v as DiscoverFilters["originFilter"],
                      }))
                    }
                    options={[
                      {
                        value: "modern_and_remasters",
                        label: "Modern & Remasters",
                      },
                      {
                        value: "originals_only",
                        label: "Switch Originals Only",
                      },
                      {
                        value: "remasters_only",
                        label: "Ports & Remasters Only",
                      },
                      {
                        value: "retro_only",
                        label: "Retro & Classic Reissues",
                      },
                      { value: "all", label: "All Releases (Include Retro)" },
                    ]}
                  />
                  <StyledSelect
                    label="Production Scale"
                    value={filters.scaleFilter}
                    onChange={(v) =>
                      onUpdateFilters((f) => ({
                        ...f,
                        scaleFilter: v as DiscoverFilters["scaleFilter"],
                      }))
                    }
                    options={[
                      { value: "any", label: "Any Scale (AAA + Indie)" },
                      { value: "aaa_only", label: "AAA Blockbusters Only" },
                      { value: "aa_only", label: "AA / Mid-Tier Studios" },
                      { value: "aaa_aa", label: "AAA & AA Combined" },
                      { value: "indie_gems", label: "Indie Craft Only" },
                    ]}
                  />
                </div>

                <div className="space-y-2.5 pt-2 border-t border-[#252a34]/70">
                  <div className="text-[10.5px] font-mono uppercase tracking-wider text-[#68707d]">
                    Format & Library Rules
                  </div>
                  <StyledSelect
                    value={filters.formatFilter}
                    onChange={(v) =>
                      onUpdateFilters((f) => ({
                        ...f,
                        formatFilter: v as DiscoverFilters["formatFilter"],
                      }))
                    }
                    options={[
                      { value: "any", label: "Any Format" },
                      { value: "physical", label: "Has Physical Cartridge" },
                      {
                        value: "physical_only",
                        label: "Physical Cartridge Only",
                      },
                      { value: "digital", label: "Active Digital eShop" },
                      { value: "nso", label: "Nintendo Switch Online" },
                      { value: "delisted", label: "Delisted / Unavailable" },
                    ]}
                  />
                  <StyledCheckbox
                    label="Has Free Demo"
                    checked={filters.requireDemo}
                    onChange={(v) =>
                      onUpdateFilters((f) => ({ ...f, requireDemo: v }))
                    }
                  />
                  <StyledCheckbox
                    label="Hide Cloud Versions"
                    checked={filters.hideCloud}
                    onChange={(v) =>
                      onUpdateFilters((f) => ({ ...f, hideCloud: v }))
                    }
                  />
                  <StyledCheckbox
                    label="Exclude Owned Series"
                    checked={filters.excludeSameFranchise}
                    onChange={(v) =>
                      onUpdateFilters((f) => ({
                        ...f,
                        excludeSameFranchise: v,
                      }))
                    }
                  />
                  <StyledCheckbox
                    label="Co-op / Multiplayer"
                    checked={filters.coopOnly}
                    onChange={(v) =>
                      onUpdateFilters((f) => ({ ...f, coopOnly: v }))
                    }
                  />
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={onResetAll}
              className="w-full mt-2 py-2 rounded border border-[#252a34] bg-[#15181e] hover:border-[#3c4454] text-[#9ba3b0] hover:text-[#edeff2] transition-colors"
            >
              Reset All Filters
            </button>
          </div>
        </OverlayScrollArea>
      </aside>
    </div>
  );
}
