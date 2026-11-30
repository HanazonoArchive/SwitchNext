"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useDiscoverCatalog } from "@/hooks/useDiscoverCatalog";
import { useFxRates } from "@/hooks/useFxRates";
import { useSidebarAnimation } from "@/hooks/useSidebarAnimation";
import {
  DEFAULT_FILTERS,
  DEFAULT_GENRES,
  PAGE_SIZE,
} from "@/lib/storage/catalogConstants";
import {
  getLibrarySnapshot,
  getServerLibrarySnapshot,
  subscribeLibrary,
  writeLibrary,
} from "@/lib/storage/libraryStore";
import {
  getPrefsSnapshot,
  getServerPrefsSnapshot,
  subscribePrefs,
  writePrefs,
} from "@/lib/storage/prefsStore";
import type { FxRatesResponse } from "@/lib/fxService";
import type {
  DiscoverFilters,
  DiscoverResponse,
  GameRecord,
  LibraryStatus,
  SortOrder,
  ViewMode,
} from "@/lib/types";
import { DecisionDossier } from "./DecisionDossier";
import { LibraryDrawer } from "./LibraryDrawer";
import { OnboardingQuiz } from "./OnboardingQuiz";
import { OverlayScrollArea } from "./OverlayScroll";
import { CatalogResultsView } from "./discovery/CatalogResultsView";
import { ModeToolbar } from "./discovery/ModeToolbar";
import { PaginationBar } from "./discovery/PaginationBar";
import { SearchStatusBar } from "./discovery/SearchStatusBar";
import { AppHeader } from "./layout/AppHeader";
import { FilterSidebar } from "./layout/FilterSidebar";

const emptySubscribe = () => () => {};

interface SwitchNextAppProps {
  initialData?: DiscoverResponse | null;
  initialFxRates?: FxRatesResponse | null;
}

/**
 * Top-level discovery workspace orchestrating header, filter sidebar, modes, results, and drawers.
 */
export function SwitchNextApp({
  initialData = null,
  initialFxRates = null,
}: SwitchNextAppProps = {}) {
  const isMounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  const library = useSyncExternalStore(
    subscribeLibrary,
    getLibrarySnapshot,
    getServerLibrarySnapshot
  );
  const prefs = useSyncExternalStore(
    subscribePrefs,
    getPrefsSnapshot,
    getServerPrefsSnapshot
  );

  const { filters, sidebarOpen, viewMode, sortBy, countryCode } = prefs;

  const [promptDraft, setPromptDraft] = useState("");
  const [page, setPage] = useState(1);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [selectedGame, setSelectedGame] = useState<GameRecord | null>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [quizDismissed, setQuizDismissed] = useState(false);

  const workspaceRef = useRef<HTMLDivElement>(null);
  const mainScrollWrapRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const fxRates = useFxRates(initialFxRates);

  const { sidebarWrapRef, closingSidebar, showSidebarDom, toggleSidebar } =
    useSidebarAnimation(sidebarOpen, (nextOpen) => {
      const curr = getPrefsSnapshot();
      writePrefs({ ...curr, sidebarOpen: nextOpen });
    });

  const {
    data,
    loading,
    errorMsg,
    trimmedPrompt,
    curatedNotesMap,
    visibleShelves,
    moreBrowseResults,
    sortedResults,
  } = useDiscoverCatalog({
    filters,
    library,
    sortBy,
    page,
    refreshNonce,
    initialData,
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const scrollWorkspaceTop = () => {
    const scroller =
      mainScrollWrapRef.current?.querySelector(".overlay-scroll-host") ??
      workspaceRef.current?.querySelector(".overlay-scroll-host");
    if (scroller) {
      scroller.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const updateCountryCode = (nextCode: string) => {
    const curr = getPrefsSnapshot();
    writePrefs({ ...curr, countryCode: nextCode });
  };

  const updateFilters = (
    updater: (prev: DiscoverFilters) => DiscoverFilters
  ) => {
    setPage(1);
    const curr = getPrefsSnapshot();
    writePrefs({ ...curr, filters: updater(curr.filters) });
  };

  const updateViewMode = (nextMode: ViewMode) => {
    const curr = getPrefsSnapshot();
    writePrefs({ ...curr, viewMode: nextMode });
  };

  const updateSortBy = (nextSort: SortOrder) => {
    setPage(1);
    const curr = getPrefsSnapshot();
    writePrefs({ ...curr, sortBy: nextSort });
  };

  const resetAllFilters = () => {
    setPromptDraft("");
    setPage(1);
    writePrefs({
      filters: DEFAULT_FILTERS,
      sidebarOpen,
      viewMode,
      sortBy: "recommended",
      countryCode,
    });
  };

  const clearPrompt = () => {
    setPromptDraft("");
    updateFilters((f) => ({ ...f, prompt: "" }));
  };

  const handleLibraryAction = (game: GameRecord, status: LibraryStatus) => {
    const existing = library.find((e) => e.gameId === game.id);
    if (existing && existing.status === status) return;
    const without = library.filter((e) => e.gameId !== game.id);
    writeLibrary([
      ...without,
      {
        gameId: game.id,
        canonicalGameId: game.canonicalGameId,
        title: game.title,
        status,
      },
    ]);
  };

  const handleRemoveLibrary = (gameId: number) => {
    writeLibrary(library.filter((e) => e.gameId !== gameId));
  };

  const handleToggleQuickLove = (game: GameRecord) => {
    const existing = library.find((e) => e.gameId === game.id);
    if (existing?.status === "loved") {
      handleRemoveLibrary(game.id);
      return;
    }
    handleLibraryAction(game, "loved");
  };

  const handlePromptSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    updateFilters((f) => ({ ...f, prompt: promptDraft }));
  };

  const selectedScores = useMemo(() => {
    if (!selectedGame || !data) return null;
    const fromBrowse = data.browseResults.find(
      (r) => r.game.id === selectedGame.id
    )?.scores;
    if (fromBrowse) return fromBrowse;
    for (const shelf of data.shelves) {
      const fromShelf = shelf.picks.find(
        (p) => p.game.id === selectedGame.id
      )?.scores;
      if (fromShelf) return fromShelf;
    }
    return null;
  }, [selectedGame, data]);

  const lovedCount = library.filter((l) => l.status === "loved").length;
  const libraryStatusMap = useMemo(
    () => new Map(library.map((e) => [e.gameId, e.status])),
    [library]
  );

  const availableGenres =
    data?.meta.availableGenres && data.meta.availableGenres.length > 0
      ? data.meta.availableGenres
      : DEFAULT_GENRES;

  const currentPage = data?.meta.page ?? page;
  const totalPages = data?.meta.totalPages ?? 1;
  const totalEligibleCount = data?.meta.totalEligible ?? 0;
  const browseTotalCount = data?.meta.browseTotal ?? totalEligibleCount;
  const rangeStart = browseTotalCount === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(currentPage * PAGE_SIZE, browseTotalCount);

  const goToPage = (nextPage: number) => {
    const clamped = Math.max(1, Math.min(totalPages, nextPage));
    if (clamped === page) return;
    setPage(clamped);
    scrollWorkspaceTop();
  };

  return (
    <div
      ref={workspaceRef}
      className="h-screen flex flex-col overflow-hidden bg-[#0e1014] text-[#edeff2]"
    >
      <AppHeader
        sidebarOpen={sidebarOpen}
        onToggleSidebar={toggleSidebar}
        searchInputRef={searchInputRef}
        promptDraft={promptDraft}
        activePrompt={filters.prompt ?? ""}
        onPromptDraftChange={(next) => {
          setPromptDraft(next);
          if (next === "" && filters.prompt) {
            updateFilters((f) => ({ ...f, prompt: "" }));
          }
        }}
        onClearPrompt={clearPrompt}
        onSubmitPrompt={handlePromptSubmit}
        libraryCount={library.length}
        lovedCount={lovedCount}
        onOpenLibrary={() => setLibraryOpen(true)}
        countryCode={countryCode}
        onChangeCountryCode={updateCountryCode}
      />

      {/* Main Workspace (Full-width Sidebar + Main Scrollers on Desktop) */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row w-full overflow-y-auto lg:overflow-hidden">
        {showSidebarDom && (
          <FilterSidebar
            sidebarWrapRef={sidebarWrapRef}
            closingSidebar={closingSidebar}
            filters={filters}
            availableGenres={availableGenres}
            onUpdateFilters={updateFilters}
            onResetAll={resetAllFilters}
          />
        )}

        <div ref={mainScrollWrapRef} className="flex-1 min-w-0 lg:h-full">
          <OverlayScrollArea
            className="lg:h-full"
            scrollClassName="p-4 lg:p-6 space-y-6"
          >
            <main className="space-y-6">
              <ModeToolbar
                filters={filters}
                sortBy={sortBy}
                viewMode={viewMode}
                totalMatched={totalEligibleCount}
                hasData={Boolean(data)}
                onUpdateFilters={updateFilters}
                onChangeSortBy={updateSortBy}
                onChangeViewMode={updateViewMode}
                onRefresh={() => setRefreshNonce((n) => n + 1)}
              />

              <OnboardingQuiz
                visible={isMounted && library.length === 0 && !quizDismissed}
                isMounted={isMounted}
                starterVibes={filters.starterVibes ?? []}
                lovedCount={lovedCount}
                libraryStatusMap={libraryStatusMap}
                onUpdateVibes={(nextVibes) =>
                  updateFilters((f) => ({
                    ...f,
                    starterVibes:
                      nextVibes.length > 0
                        ? nextVibes.slice(0, 8)
                        : DEFAULT_FILTERS.starterVibes,
                  }))
                }
                onToggleLove={handleToggleQuickLove}
                onStartNow={() => setLibraryOpen(true)}
                onDismiss={() => setQuizDismissed(true)}
                onReopen={() => setQuizDismissed(false)}
              />

              <SearchStatusBar
                visible={isMounted && Boolean(trimmedPrompt)}
                trimmedPrompt={trimmedPrompt}
                browseTotalCount={browseTotalCount}
                hasData={Boolean(data)}
                loading={loading}
                onClearSearch={clearPrompt}
              />

              <CatalogResultsView
                data={data}
                loading={loading}
                errorMsg={errorMsg}
                hasInitialData={Boolean(initialData)}
                mode={filters.mode}
                sortBy={sortBy}
                viewMode={viewMode}
                trimmedPrompt={trimmedPrompt}
                currentPage={currentPage}
                totalPages={totalPages}
                rangeStart={rangeStart}
                rangeEnd={rangeEnd}
                totalEligibleCount={totalEligibleCount}
                browseTotalCount={browseTotalCount}
                visibleShelves={visibleShelves}
                moreBrowseResults={moreBrowseResults}
                sortedResults={sortedResults}
                curatedNotesMap={curatedNotesMap}
                libraryStatusMap={libraryStatusMap}
                countryCode={countryCode}
                fxRates={fxRates}
                onSelectGame={setSelectedGame}
                onLibraryAction={handleLibraryAction}
              />

              <PaginationBar
                currentPage={currentPage}
                totalPages={totalPages}
                rangeStart={rangeStart}
                rangeEnd={rangeEnd}
                browseTotalCount={browseTotalCount}
                onGoToPage={goToPage}
              />
            </main>
          </OverlayScrollArea>
        </div>
      </div>

      {/* Slide-over Drawers */}
      <DecisionDossier
        game={selectedGame}
        scores={selectedScores}
        curatedNote={selectedGame ? curatedNotesMap.get(selectedGame.id) : null}
        countryCode={countryCode}
        fxRates={fxRates}
        onClose={() => setSelectedGame(null)}
        onLibraryAction={handleLibraryAction}
      />

      <LibraryDrawer
        open={libraryOpen}
        library={library}
        onClose={() => setLibraryOpen(false)}
        onSetStatus={handleLibraryAction}
        onRemove={handleRemoveLibrary}
        onImport={(entries) => writeLibrary(entries)}
      />
    </div>
  );
}
