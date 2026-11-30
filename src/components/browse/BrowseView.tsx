"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { OverlayScrollArea } from "@/components/OverlayScroll";
import { CatalogResultsView } from "@/components/discovery/CatalogResultsView";
import { ModeToolbar } from "@/components/discovery/ModeToolbar";
import { PaginationBar } from "@/components/discovery/PaginationBar";
import { SearchStatusBar } from "@/components/discovery/SearchStatusBar";
import { AppHeader, type AppNavTab } from "@/components/layout/AppHeader";
import { FilterSidebar } from "@/components/layout/FilterSidebar";
import { useDiscoverCatalog } from "@/hooks/useDiscoverCatalog";
import { useFxRates } from "@/hooks/useFxRates";
import { useSidebarAnimation } from "@/hooks/useSidebarAnimation";
import { useUserStores } from "@/hooks/useUserStores";
import type { FxRatesResponse } from "@/lib/fxService";
import {
  buildBrowseUrl,
  buildGameUrl,
  parseBrowseSearchParams,
  type BrowseUrlState,
} from "@/lib/navigation/browseParams";
import { DEFAULT_GENRES, PAGE_SIZE } from "@/lib/storage/catalogConstants";
import type { DiscoverFilters, DiscoverResponse, SortOrder } from "@/lib/types";

export function BrowseView({
  initialUrlState,
  initialData = null,
  initialFxRates = null,
}: {
  initialUrlState: BrowseUrlState;
  initialData?: DiscoverResponse | null;
  initialFxRates?: FxRatesResponse | null;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlState = useMemo(() => {
    const str = searchParams.toString();
    return str ? parseBrowseSearchParams(searchParams) : initialUrlState;
  }, [searchParams, initialUrlState]);

  const { filters, sortBy, page } = urlState;

  const {
    library,
    prefs,
    lovedCount,
    libraryStatusMap,
    setLibraryStatus,
    setCountryCode,
    setViewMode,
    setSidebarOpen,
  } = useUserStores();
  const fxRates = useFxRates(initialFxRates);

  const [refreshNonce, setRefreshNonce] = useState(0);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const mainScrollWrapRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const { sidebarWrapRef, closingSidebar, showSidebarDom, toggleSidebar } =
    useSidebarAnimation(prefs.sidebarOpen, setSidebarOpen);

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
    includeShelves: false,
    initialData,
  });

  const scrollWorkspaceTop = useCallback(() => {
    const scroller =
      mainScrollWrapRef.current?.querySelector(".overlay-scroll-host") ??
      workspaceRef.current?.querySelector(".overlay-scroll-host");
    if (scroller) {
      scroller.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, []);

  const searchKey = searchParams.toString();
  useEffect(() => {
    scrollWorkspaceTop();
  }, [searchKey, scrollWorkspaceTop]);

  const navigateState = useCallback(
    (next: Partial<BrowseUrlState>) => {
      router.push(
        buildBrowseUrl({
          filters: next.filters ?? filters,
          sortBy: next.sortBy ?? sortBy,
          page: next.page ?? 1,
        })
      );
    },
    [router, filters, sortBy]
  );

  const updateFilters = useCallback(
    (updater: (prev: DiscoverFilters) => DiscoverFilters) => {
      navigateState({ filters: updater(filters), page: 1 });
    },
    [navigateState, filters]
  );

  const updateSortBy = useCallback(
    (nextSort: SortOrder) => {
      navigateState({ sortBy: nextSort, page: 1 });
    },
    [navigateState]
  );

  const resetAllFilters = useCallback(() => {
    router.push("/browse");
  }, [router]);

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

  const activeTab: AppNavTab =
    filters.mode === "on_sale"
      ? "deals"
      : filters.consoleTarget === "switch2" || filters.mode === "switch2_picks"
        ? "switch2"
        : "browse";

  return (
    <div
      ref={workspaceRef}
      className="h-screen flex flex-col overflow-hidden bg-[#0e1014] text-[#edeff2]"
    >
      <AppHeader
        activeTab={activeTab}
        showSidebarToggle
        sidebarOpen={prefs.sidebarOpen}
        onToggleSidebar={toggleSidebar}
        searchInputRef={searchInputRef}
        activePrompt={filters.prompt ?? ""}
        onSubmitSearch={(nextPrompt) =>
          updateFilters((f) => ({ ...f, prompt: nextPrompt }))
        }
        onClearSearch={() => updateFilters((f) => ({ ...f, prompt: "" }))}
        libraryCount={library.length}
        lovedCount={lovedCount}
        countryCode={prefs.countryCode}
        onChangeCountryCode={setCountryCode}
      />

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
                viewMode={prefs.viewMode}
                totalMatched={totalEligibleCount}
                hasData={Boolean(data)}
                onUpdateFilters={updateFilters}
                onChangeSortBy={updateSortBy}
                onChangeViewMode={setViewMode}
                onRefresh={() => setRefreshNonce((n) => n + 1)}
              />

              <SearchStatusBar
                visible={Boolean(trimmedPrompt)}
                trimmedPrompt={trimmedPrompt}
                browseTotalCount={browseTotalCount}
                hasData={Boolean(data)}
                loading={loading}
                onClearSearch={() =>
                  updateFilters((f) => ({ ...f, prompt: "" }))
                }
              />

              <CatalogResultsView
                data={data}
                loading={loading}
                errorMsg={errorMsg}
                hasInitialData={Boolean(initialData)}
                mode={filters.mode}
                sortBy={sortBy}
                viewMode={prefs.viewMode}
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
                countryCode={prefs.countryCode}
                fxRates={fxRates}
                onSelectGame={(game) => router.push(buildGameUrl(game.slug))}
                onLibraryAction={setLibraryStatus}
              />

              <PaginationBar
                currentPage={currentPage}
                totalPages={totalPages}
                rangeStart={rangeStart}
                rangeEnd={rangeEnd}
                browseTotalCount={browseTotalCount}
                buildPageHref={(targetPage) =>
                  buildBrowseUrl({ filters, sortBy, page: targetPage })
                }
                onGoToPage={scrollWorkspaceTop}
              />
            </main>
          </OverlayScrollArea>
        </div>
      </div>
    </div>
  );
}
