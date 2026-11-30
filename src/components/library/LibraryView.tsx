"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Download, Search, Upload } from "lucide-react";
import { OverlayScrollArea } from "@/components/OverlayScroll";
import { AppHeader } from "@/components/layout/AppHeader";
import { LibraryCatalogList } from "@/components/library/LibraryCatalogList";
import { LibraryExcludedList } from "@/components/library/LibraryExcludedList";
import { useFxRates } from "@/hooks/useFxRates";
import { useUserStores } from "@/hooks/useUserStores";
import type { FxRatesResponse } from "@/lib/fxService";
import { sanitizeImportedLibraryJson } from "@/lib/storage/libraryStore";
import type { GameRecord, LibraryStatus } from "@/lib/types";

const PAGE_LIMIT = 30;

export function LibraryView({
  initialFxRates = null,
}: {
  initialFxRates?: FxRatesResponse | null;
}) {
  const {
    library,
    prefs,
    lovedCount,
    libraryStatusMap,
    setLibraryStatus,
    removeLibraryEntry,
    replaceLibrary,
    setCountryCode,
  } = useUserStores();
  useFxRates(initialFxRates);

  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | LibraryStatus>("all");
  const [importNote, setImportNote] = useState<string | null>(null);
  const [catalogState, setCatalogState] = useState<{
    loadedForQuery: string | null;
    games: GameRecord[];
    total: number;
    hasMore: boolean;
    loadingMore: boolean;
  }>({
    loadedForQuery: null,
    games: [],
    total: 0,
    hasMore: false,
    loadingMore: false,
  });

  const inputRef = useRef<HTMLInputElement>(null);
  const isLoadingInitial = catalogState.loadedForQuery !== query;

  useEffect(() => {
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const trimmed = query.trim();
        const sortParam = trimmed ? "az" : "quality";
        const hideSlopParam = trimmed ? "false" : "true";
        const res = await fetch(
          `/api/games?q=${encodeURIComponent(query)}&hideSlop=${hideSlopParam}&sort=${sortParam}&limit=${PAGE_LIMIT}&offset=0`,
          { signal: ctrl.signal }
        );
        if (res.ok) {
          const data = (await res.json()) as {
            games: GameRecord[];
            total?: number;
            hasMore?: boolean;
          };
          setCatalogState({
            loadedForQuery: query,
            games: data.games,
            total: data.total ?? data.games.length,
            hasMore: Boolean(data.hasMore),
            loadingMore: false,
          });
        }
      } catch {
        // Ignore abort
      }
    }, 140);

    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [query]);

  const handleLoadMore = async () => {
    if (catalogState.loadingMore || !catalogState.hasMore) return;
    const nextOffset = catalogState.games.length;
    setCatalogState((prev) => ({ ...prev, loadingMore: true }));
    try {
      const trimmed = query.trim();
      const sortParam = trimmed ? "az" : "quality";
      const hideSlopParam = trimmed ? "false" : "true";
      const res = await fetch(
        `/api/games?q=${encodeURIComponent(query)}&hideSlop=${hideSlopParam}&sort=${sortParam}&limit=${PAGE_LIMIT}&offset=${nextOffset}`
      );
      if (!res.ok) {
        setCatalogState((prev) => ({ ...prev, loadingMore: false }));
        return;
      }
      const data = (await res.json()) as {
        games: GameRecord[];
        total?: number;
        hasMore?: boolean;
      };
      setCatalogState((prev) => {
        const seen = new Set(prev.games.map((g) => g.id));
        const appended = data.games.filter((g) => !seen.has(g.id));
        return {
          ...prev,
          games: [...prev.games, ...appended],
          total: data.total ?? prev.total,
          hasMore: Boolean(data.hasMore),
          loadingMore: false,
        };
      });
    } catch {
      setCatalogState((prev) => ({ ...prev, loadingMore: false }));
    }
  };

  const ownedCount = useMemo(
    () => library.filter((e) => e.status === "owned").length,
    [library]
  );
  const skippedCount = useMemo(
    () => library.filter((e) => e.status === "disliked").length,
    [library]
  );
  const filteredExcluded = useMemo(
    () =>
      statusFilter === "all"
        ? library
        : library.filter((e) => e.status === statusFilter),
    [library, statusFilter]
  );

  const handleExport = () => {
    const blob = new Blob([JSON.stringify(library, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "switchnext-library.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || file.size > 512 * 1024) {
      setImportNote("Backup file must be valid JSON under 512 KB.");
      return;
    }
    const sanitized = sanitizeImportedLibraryJson(await file.text());
    if (!sanitized) {
      setImportNote("Could not read valid library entries from JSON file.");
      return;
    }
    replaceLibrary(sanitized);
    setImportNote(`Imported ${sanitized.length} library entries.`);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#0e1014] text-[#edeff2]">
      <AppHeader
        activeTab="library"
        libraryCount={library.length}
        lovedCount={lovedCount}
        countryCode={prefs.countryCode}
        onChangeCountryCode={setCountryCode}
      />

      <OverlayScrollArea className="flex-1" scrollClassName="p-4 lg:p-6">
        <main className="max-w-6xl mx-auto space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#252a34]">
            <div className="space-y-1">
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#c94a43]">
                My Switch Library
              </span>
              <h1 className="text-lg sm:text-xl font-semibold text-[#edeff2]">
                Track Owned Games &amp; Tune Recommendations
              </h1>
              <p className="text-xs text-[#9ba3b0]">
                Saved in your browser storage. Owned and Loved games calibrate your picks and are excluded from buy-next browsing.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleExport}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#252a34] bg-[#15181e] hover:border-[#3c4454] text-xs text-[#9ba3b0] hover:text-[#edeff2] transition-colors"
              >
                <Download className="w-3.5 h-3.5" /> Export JSON
              </button>
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#252a34] bg-[#15181e] hover:border-[#3c4454] text-xs text-[#9ba3b0] hover:text-[#edeff2] cursor-pointer transition-colors">
                <Upload className="w-3.5 h-3.5" /> Import JSON
                <input
                  type="file"
                  accept="application/json"
                  onChange={handleImportFile}
                  className="hidden"
                />
              </label>
              <Link
                href="/browse"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#c94a43] hover:bg-[#b53e38] text-xs font-medium text-white transition-colors"
              >
                Browse Unowned <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>

          {importNote && (
            <div className="p-2.5 rounded border border-[#252a34] bg-[#15181e] text-xs text-[#9ba3b0]">
              {importNote}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <section className="lg:col-span-5 rounded-lg border border-[#252a34] bg-[#15181e] p-4 space-y-4">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: "all", label: `All (${library.length})` },
                    { id: "loved", label: `Loved (${lovedCount})` },
                    { id: "owned", label: `Own It (${ownedCount})` },
                    { id: "disliked", label: `Skipped (${skippedCount})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStatusFilter(tab.id)}
                    className={`px-2.5 py-1 rounded text-xs border transition-colors ${
                      statusFilter === tab.id
                        ? "bg-[#c94a43] border-[#c94a43] text-white font-medium"
                        : "bg-[#0e1014] border-[#252a34] text-[#9ba3b0] hover:text-[#edeff2]"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <LibraryExcludedList
                library={filteredExcluded}
                onRemove={removeLibraryEntry}
              />
            </section>

            <section className="lg:col-span-7 rounded-lg border border-[#252a34] bg-[#15181e] p-4 space-y-4">
              <div className="relative">
                <Search className="w-4 h-4 text-[#68707d] absolute left-3 top-2.5" />
                <input
                  ref={inputRef}
                  type="text"
                  maxLength={120}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search Switch catalog to mark Loved, Own It, or Skip..."
                  className="w-full pl-9 pr-3 py-2 text-xs rounded bg-[#0e1014] border border-[#252a34] text-[#edeff2] placeholder:text-[#68707d] focus:outline-none focus:border-[#c94a43] transition-colors"
                />
              </div>

              <LibraryCatalogList
                isLoadingInitial={isLoadingInitial}
                isSearching={Boolean(query.trim())}
                games={catalogState.games}
                total={catalogState.total}
                hasMore={catalogState.hasMore}
                loadingMore={catalogState.loadingMore}
                pageLimit={PAGE_LIMIT}
                statusMap={libraryStatusMap}
                onSetStatus={setLibraryStatus}
                onLoadMore={handleLoadMore}
              />
            </section>
          </div>
        </main>
      </OverlayScrollArea>
    </div>
  );
}
