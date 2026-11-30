"use client";

import { useEffect, useRef } from "react";
import { animate, createScope, stagger } from "animejs";
import { Filter } from "lucide-react";
import type {
  DiscoverResponse,
  DiscoveryMode,
  GameRecord,
  LibraryStatus,
  RankedGame,
  SortOrder,
  ViewMode,
} from "@/lib/types";
import { GameCard } from "../GameCard";
import { LoadingScreen } from "../LoadingScreen";
import { ShelfCarousel } from "../ShelfCarousel";
import { DISCOVERY_MODES } from "@/lib/storage/catalogConstants";

export interface CuratedNoteSummary {
  pulledBy: string;
  fitSummary: string;
  caveat: string;
}

interface CatalogResultsViewProps {
  data: DiscoverResponse | null;
  loading: boolean;
  errorMsg: string | null;
  hasInitialData?: boolean;
  mode: DiscoveryMode;
  sortBy: SortOrder;
  viewMode: ViewMode;
  trimmedPrompt: string;
  currentPage: number;
  totalPages: number;
  rangeStart: number;
  rangeEnd: number;
  totalEligibleCount: number;
  browseTotalCount: number;
  visibleShelves: DiscoverResponse["shelves"];
  moreBrowseResults: RankedGame[];
  sortedResults: RankedGame[];
  curatedNotesMap: Map<number, CuratedNoteSummary>;
  libraryStatusMap: Map<number, LibraryStatus>;
  countryCode: string;
  fxRates: Record<string, number>;
  onSelectGame: (game: GameRecord) => void;
  onLibraryAction: (game: GameRecord, status: LibraryStatus) => void;
}

const LIST_CONTAINER_CLASSES: Record<ViewMode, string> = {
  list: "flex flex-col gap-2.5",
  detailed: "grid grid-cols-1 xl:grid-cols-2 gap-4",
  tile: "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5",
};

/**
 * Renders contextual loading state, empty filter state, curated shelves, or paginated game cards.
 */
export function CatalogResultsView({
  data,
  loading,
  errorMsg,
  hasInitialData = false,
  mode,
  sortBy,
  viewMode,
  trimmedPrompt,
  currentPage,
  totalPages,
  rangeStart,
  rangeEnd,
  totalEligibleCount,
  browseTotalCount,
  visibleShelves,
  moreBrowseResults,
  sortedResults,
  curatedNotesMap,
  libraryStatusMap,
  countryCode,
  fxRates,
  onSelectGame,
  onLibraryAction,
}: CatalogResultsViewProps) {
  const resultsRef = useRef<HTMLDivElement>(null);
  const skipInitialStaggerRef = useRef(hasInitialData);

  useEffect(() => {
    if (!data || loading || !resultsRef.current) return;
    if (skipInitialStaggerRef.current) {
      skipInitialStaggerRef.current = false;
      return;
    }
    const scope = createScope({
      root: resultsRef,
      mediaQueries: { reduceMotion: "(prefers-reduced-motion)" },
    }).add((self) => {
      if (self?.matches?.reduceMotion) return;
      const cards = resultsRef.current?.querySelectorAll(".game-card-anim");
      if (cards && cards.length > 0) {
        animate(cards, {
          opacity: [0, 1],
          translateY: [10, 0],
          delay: stagger(18),
          duration: 240,
          ease: "out(3)",
        });
      }
    });
    return () => scope.revert();
  }, [data, loading, viewMode, sortBy]);

  const listContainerClass = LIST_CONTAINER_CLASSES[viewMode];
  const showMatchBadge = Boolean(trimmedPrompt) && Boolean(data);
  const showCuratedShelves =
    visibleShelves.length > 0 &&
    mode !== "all" &&
    currentPage === 1 &&
    sortBy === "recommended";

  const renderCard = (item: RankedGame, includeCuratedNotes: boolean) => {
    const note = curatedNotesMap.get(item.game.id);
    return (
      <GameCard
        key={item.game.id}
        game={item.game}
        scores={item.scores}
        pulledBy={note?.pulledBy}
        fitSummary={includeCuratedNotes ? note?.fitSummary : undefined}
        caveat={includeCuratedNotes ? note?.caveat : undefined}
        libraryStatus={libraryStatusMap.get(item.game.id)}
        showMatchBadge={showMatchBadge}
        viewMode={viewMode}
        countryCode={countryCode}
        fxRates={fxRates}
        onSelect={onSelectGame}
        onLibraryAction={onLibraryAction}
      />
    );
  };

  const modeLabel =
    DISCOVERY_MODES.find((m) => m.id === mode)?.label ?? "Matching Games";
  const loadingLabel = trimmedPrompt
    ? `Searching catalog for "${trimmedPrompt}"...`
    : mode !== "balanced"
      ? `Loading ${modeLabel}...`
      : currentPage > 1
        ? `Loading page ${currentPage}...`
        : "Loading catalog contents...";
  const loadingDetail = trimmedPrompt
    ? "Matching titles, aliases, and gameplay tags"
    : currentPage > 1
      ? `Fetching page ${currentPage} results with verified pricing & ratings`
      : "Sorting verified Nintendo Switch games";

  return (
    <>
      {errorMsg && (
        <div className="p-3 rounded border border-[#c94a43]/50 bg-[#c94a43]/10 text-xs text-[#edeff2]">
          {errorMsg}
        </div>
      )}

      {loading ? (
        <LoadingScreen label={loadingLabel} detail={loadingDetail} />
      ) : data && sortedResults.length === 0 ? (
        <div className="py-16 text-center space-y-2 border border-dashed border-[#252a34] rounded-md">
          <Filter className="w-5 h-5 mx-auto text-[#68707d]" />
          <p className="text-sm text-[#edeff2]">
            No games match this exact filter combination.
          </p>
          <p className="text-xs text-[#68707d]">
            Try clearing Region, Max Price, or Switch Originals Only.
          </p>
        </div>
      ) : (
        data && (
          <div ref={resultsRef} className="space-y-8">
            {showCuratedShelves ? (
              <>
                {visibleShelves.map((shelf) => (
                  <ShelfCarousel
                    key={shelf.name}
                    title={shelf.name}
                    subtitle={shelf.subtitle}
                    picks={shelf.picks}
                    showMatchBadge={showMatchBadge}
                    countryCode={countryCode}
                    fxRates={fxRates}
                    onSelect={onSelectGame}
                    onLibraryAction={onLibraryAction}
                  />
                ))}

                {moreBrowseResults.length > 0 && (
                  <section className="space-y-3 pt-2 border-t border-[#252a34]">
                    <div className="flex items-baseline justify-between gap-2">
                      <div>
                        <h2 className="text-[15px] font-semibold tracking-tight text-[#edeff2]">
                          {visibleShelves.length > 0
                            ? `More Ranked Matches (${moreBrowseResults.length} on page)`
                            : `Ranked Matches (${rangeStart}–${rangeEnd} of ${totalEligibleCount})`}
                        </h2>
                        <p className="text-xs text-[#68707d]">
                          Showing 48 per page across verified scores, taste fit, and catalog diversity
                        </p>
                      </div>
                    </div>
                    <div className={listContainerClass}>
                      {moreBrowseResults.map((item) => renderCard(item, false))}
                    </div>
                  </section>
                )}
              </>
            ) : (
              <section className="space-y-3">
                <div>
                  <h2 className="text-[15px] font-semibold tracking-tight text-[#edeff2]">
                    {trimmedPrompt
                      ? data.meta.plannedOverrides &&
                        Boolean(
                          (data.meta.plannedOverrides as { requireTasteMatch?: boolean })
                            .requireTasteMatch
                        )
                        ? `Recommended for "${trimmedPrompt}" (${rangeStart}–${rangeEnd} of ${browseTotalCount})`
                        : `Search Results for "${trimmedPrompt}" (${rangeStart}–${rangeEnd} of ${browseTotalCount})`
                      : mode === "all"
                        ? `All Games (${rangeStart}–${rangeEnd} of ${browseTotalCount})`
                        : `Matching Games (${rangeStart}–${rangeEnd} of ${browseTotalCount})`}
                  </h2>
                  <p className="text-xs text-[#68707d]">
                    {trimmedPrompt
                      ? data.meta.plannedOverrides &&
                        Boolean(
                          (data.meta.plannedOverrides as { requireTasteMatch?: boolean })
                            .requireTasteMatch
                        )
                        ? "Matched across gameplay style, genres, and similar game archetypes"
                        : "Matched across titles, keywords, genres, acronyms, and eShop/game IDs"
                      : mode === "all"
                        ? "Browsing the full catalog from Neon Postgres, 48 titles per page"
                        : `Sorted page ${currentPage} of ${totalPages} across all matched games`}
                  </p>
                </div>
                <div className={listContainerClass}>
                  {sortedResults.map((item) => renderCard(item, true))}
                </div>
              </section>
            )}
          </div>
        )
      )}
    </>
  );
}
