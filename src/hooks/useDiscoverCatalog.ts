"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { CuratedNoteSummary } from "@/components/discovery/CatalogResultsView";
import { DEFAULT_FILTERS, PAGE_SIZE } from "@/lib/storage/catalogConstants";
import {
  readBrowserDiscoverCache,
  writeBrowserDiscoverCache,
} from "@/lib/storage/discoverCache";
import type {
  DiscoverFilters,
  DiscoverResponse,
  LibraryEntry,
  RankedGame,
  SortOrder,
} from "@/lib/types";

const INITIAL_DEFAULT_REQUEST_KEY = JSON.stringify({
  filters: DEFAULT_FILTERS,
  library: [],
  sortBy: "recommended",
  page: 1,
  pageSize: PAGE_SIZE,
  includeShelves: true,
});

interface UseDiscoverCatalogParams {
  filters: DiscoverFilters;
  library: LibraryEntry[];
  sortBy: SortOrder;
  page: number;
  refreshNonce: number;
  includeShelves?: boolean;
  initialData?: DiscoverResponse | null;
}

/**
 * Manages `/api/discover` fetching with SSR initial hydration, browser cache, and shelf deduplication.
 */
export function useDiscoverCatalog({
  filters,
  library,
  sortBy,
  page,
  refreshNonce,
  includeShelves = true,
  initialData = null,
}: UseDiscoverCatalogParams) {
  const requestKey = useMemo(
    () =>
      JSON.stringify({
        filters,
        library,
        sortBy,
        page,
        pageSize: PAGE_SIZE,
        includeShelves,
      }),
    [filters, library, sortBy, page, includeShelves]
  );

  const initialMatchKey = useMemo(() => {
    if (!initialData) return null;
    if (
      page === (initialData.meta.page ?? 1) &&
      includeShelves === (initialData.shelves.length > 0 || filters.mode === "all") &&
      library.length === 0 &&
      !(filters.prompt ?? "").trim()
    ) {
      return requestKey;
    }
    return null;
  }, [initialData, page, includeShelves, library.length, filters.prompt, filters.mode, requestKey]);

  const [resultState, setResultState] = useState<{
    key: string;
    nonce: number;
    data: DiscoverResponse | null;
    error: string | null;
    fromBrowserCache: boolean;
  }>(() =>
    initialData && initialMatchKey
      ? {
          key: initialMatchKey,
          nonce: 0,
          data: initialData,
          error: null,
          fromBrowserCache: false,
        }
      : { key: "", nonce: -1, data: null, error: null, fromBrowserCache: false }
  );

  const lastForcedNonceRef = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const isForced = refreshNonce !== lastForcedNonceRef.current;
    lastForcedNonceRef.current = refreshNonce;

    const load = async () => {
      if (
        !isForced &&
        initialData &&
        (requestKey === INITIAL_DEFAULT_REQUEST_KEY || requestKey === initialMatchKey)
      ) {
        writeBrowserDiscoverCache(requestKey, initialData);
        if (active) {
          setResultState((prev) =>
            prev.key === requestKey &&
            prev.nonce === refreshNonce &&
            prev.data === initialData
              ? prev
              : {
                  key: requestKey,
                  nonce: refreshNonce,
                  data: initialData,
                  error: null,
                  fromBrowserCache: true,
                }
          );
        }
        return;
      }

      if (!isForced) {
        const cached = readBrowserDiscoverCache(requestKey);
        if (cached) {
          if (active) {
            setResultState({
              key: requestKey,
              nonce: refreshNonce,
              data: cached,
              error: null,
              fromBrowserCache: true,
            });
          }
          return;
        }
      }

      try {
        const res = await fetch("/api/discover", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            filters,
            library,
            sortBy,
            page,
            pageSize: PAGE_SIZE,
            includeShelves,
          }),
          signal: controller.signal,
        });
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json?.error || `HTTP ${res.status}`);
        }
        const payload = json as DiscoverResponse;
        writeBrowserDiscoverCache(requestKey, payload);
        if (active) {
          setResultState({
            key: requestKey,
            nonce: refreshNonce,
            data: payload,
            error: null,
            fromBrowserCache: false,
          });
        }
      } catch (err) {
        if (!active || (err instanceof Error && err.name === "AbortError")) {
          return;
        }
        setResultState((prev) => ({
          key: requestKey,
          nonce: refreshNonce,
          data: prev.data,
          error: err instanceof Error ? err.message : "Failed to fetch picks",
          fromBrowserCache: false,
        }));
      }
    };

    void load();

    return () => {
      active = false;
      controller.abort();
    };
  }, [
    filters,
    library,
    sortBy,
    page,
    includeShelves,
    requestKey,
    initialMatchKey,
    refreshNonce,
    initialData,
  ]);

  const isUpToDate =
    resultState.key === requestKey && resultState.nonce === refreshNonce;
  const loading = !isUpToDate;
  const data = resultState.data;
  const errorMsg = isUpToDate ? resultState.error : null;

  const trimmedPrompt = (filters.prompt ?? "").trim();

  const curatedNotesMap = useMemo(() => {
    const map = new Map<number, CuratedNoteSummary>();
    for (const shelf of data?.shelves ?? []) {
      for (const p of shelf.picks) {
        map.set(p.game.id, {
          pulledBy: p.pulledBy,
          fitSummary: p.fitSummary,
          caveat: p.caveat,
        });
      }
    }
    return map;
  }, [data]);

  const { visibleShelves, moreBrowseResults, sortedResults } = useMemo(() => {
    if (!data) {
      return {
        visibleShelves: [] as DiscoverResponse["shelves"],
        moreBrowseResults: [] as RankedGame[],
        sortedResults: [] as RankedGame[],
      };
    }

    const libKeys = new Set(library.map((l) => l.canonicalGameId));
    const libIds = new Set(library.map((l) => l.gameId));
    const hasSearchQuery = Boolean(trimmedPrompt);
    const shelfSeen = new Set<number>();
    const shelfCanonicals = new Set<string>();

    const nextShelves = data.shelves
      .map((shelf) => ({
        ...shelf,
        picks: shelf.picks.filter((p) => {
          if (
            libIds.has(p.game.id) ||
            libKeys.has(p.game.canonicalGameId) ||
            shelfSeen.has(p.game.id) ||
            shelfCanonicals.has(p.game.canonicalGameId)
          ) {
            return false;
          }
          shelfSeen.add(p.game.id);
          shelfCanonicals.add(p.game.canonicalGameId);
          return true;
        }),
      }))
      .filter((s) => s.picks.length > 0);

    const uniqueBrowseSeen = new Set<number>();
    const uniqueBrowseCanonicals = new Set<string>();
    const cleanBrowse = data.browseResults.filter((item) => {
      if (
        (!hasSearchQuery &&
          (libIds.has(item.game.id) || libKeys.has(item.game.canonicalGameId))) ||
        uniqueBrowseSeen.has(item.game.id) ||
        uniqueBrowseCanonicals.has(item.game.canonicalGameId)
      ) {
        return false;
      }
      uniqueBrowseSeen.add(item.game.id);
      uniqueBrowseCanonicals.add(item.game.canonicalGameId);
      return true;
    });

    const extraMatches = cleanBrowse.filter(
      (item) =>
        !shelfSeen.has(item.game.id) &&
        !shelfCanonicals.has(item.game.canonicalGameId)
    );

    return {
      visibleShelves: nextShelves,
      moreBrowseResults: extraMatches,
      sortedResults: cleanBrowse,
    };
  }, [data, library, trimmedPrompt]);

  return {
    data,
    loading,
    errorMsg,
    trimmedPrompt,
    curatedNotesMap,
    visibleShelves,
    moreBrowseResults,
    sortedResults,
  };
}
