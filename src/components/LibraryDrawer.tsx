"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { animate, createScope, stagger } from "animejs";
import { Download, Search, Upload, X } from "lucide-react";
import { sanitizeTextInput } from "@/lib/security/inputSanitizer";
import type { GameRecord, LibraryEntry, LibraryStatus } from "@/lib/types";
import { LibraryCatalogList } from "./library/LibraryCatalogList";
import { LibraryExcludedList } from "./library/LibraryExcludedList";
import { OverlayScrollArea } from "./OverlayScroll";

interface LibraryDrawerProps {
  open: boolean;
  library: LibraryEntry[];
  onClose: () => void;
  onSetStatus: (game: GameRecord, status: LibraryStatus) => void;
  onRemove: (gameId: number) => void;
  onImport: (entries: LibraryEntry[]) => void;
}

const PAGE_LIMIT = 30;

export function LibraryDrawer({
  open,
  library,
  onClose,
  onSetStatus,
  onRemove,
  onImport,
}: LibraryDrawerProps) {
  const [query, setQuery] = useState("");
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

  const rootRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const closingRef = useRef(false);
  const lastAnimatedLenRef = useRef(0);

  const isLoadingInitial = open && catalogState.loadedForQuery !== query;

  const handleAnimatedClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    const panel = panelRef.current;
    const backdrop = backdropRef.current;
    if (!panel || !backdrop) {
      closingRef.current = false;
      onClose();
      return;
    }
    animate(backdrop, { opacity: [1, 0], duration: 160, ease: "out(2)" });
    animate(panel, {
      translateX: [0, 40],
      opacity: [1, 0],
      duration: 180,
      ease: "in(2)",
      onComplete: () => {
        closingRef.current = false;
        onClose();
      },
    });
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    closingRef.current = false;
    const scope = createScope({
      root: rootRef,
      mediaQueries: { reduceMotion: "(prefers-reduced-motion)" },
    }).add((self) => {
      const dur = self?.matches?.reduceMotion ? 0 : 250;
      if (backdropRef.current) {
        animate(backdropRef.current, {
          opacity: [0, 1],
          duration: dur * 0.8,
          ease: "out(2)",
        });
      }
      if (panelRef.current) {
        animate(panelRef.current, {
          translateX: [40, 0],
          opacity: [0, 1],
          duration: dur,
          ease: "out(3)",
        });
      }
    });
    const focusTimer = setTimeout(() => {
      inputRef.current?.focus();
    }, 80);
    return () => {
      clearTimeout(focusTimer);
      scope.revert();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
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
          lastAnimatedLenRef.current = 0;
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
  }, [open, query]);

  useEffect(() => {
    if (!open || isLoadingInitial || catalogState.games.length === 0) return;
    const rows = rootRef.current?.querySelectorAll(".library-row-anim");
    if (!rows || rows.length === 0) return;
    const startIdx = lastAnimatedLenRef.current;
    const freshRows = Array.from(rows).slice(startIdx);
    lastAnimatedLenRef.current = rows.length;
    if (freshRows.length === 0) return;
    const anim = animate(freshRows, {
      opacity: [0, 1],
      translateY: [6, 0],
      delay: stagger(14),
      duration: 180,
      ease: "out(3)",
    });
    return () => {
      anim.pause();
    };
  }, [open, isLoadingInitial, catalogState.games]);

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

  if (!open) return null;

  const statusMap = new Map(library.map((e) => [e.gameId, e.status]));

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
    if (!file || file.size > 512 * 1024) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (Array.isArray(parsed)) {
        const sanitized: LibraryEntry[] = [];
        for (const item of parsed) {
          if (sanitized.length >= 300) break;
          if (
            !item ||
            typeof item !== "object" ||
            !Number.isSafeInteger(item.gameId) ||
            item.gameId <= 0 ||
            item.gameId > 10_000_000 ||
            typeof item.canonicalGameId !== "string" ||
            typeof item.title !== "string" ||
            (item.status !== "loved" &&
              item.status !== "owned" &&
              item.status !== "disliked")
          ) {
            continue;
          }
          const canonicalGameId = sanitizeTextInput(item.canonicalGameId, 120);
          const title = sanitizeTextInput(item.title, 200);
          if (!canonicalGameId || !title) continue;
          sanitized.push({
            gameId: item.gameId,
            canonicalGameId,
            title,
            status: item.status,
          });
        }
        onImport(sanitized);
      }
    } catch {
      // Ignore malformed JSON
    }
  };

  return (
    <div ref={rootRef} className="fixed inset-0 z-50 flex justify-end">
      <div
        ref={backdropRef}
        onClick={handleAnimatedClose}
        className="fixed inset-0 bg-black/65"
      />
      <aside
        ref={panelRef}
        onClick={(e) => e.stopPropagation()}
        className="relative z-10 w-full max-w-lg h-full bg-[#15181e] border-l border-[#252a34] flex flex-col"
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#252a34]">
          <div>
            <span className="text-[11px] font-mono uppercase tracking-wider text-[#68707d]">
              My Switch Library
            </span>
            <h2 className="text-base font-semibold text-[#edeff2]">
              Exclude Owned & Tune Taste
            </h2>
          </div>
          <button
            type="button"
            onClick={handleAnimatedClose}
            className="p-1.5 rounded hover:bg-[#1c2028] text-[#9ba3b0] hover:text-[#edeff2] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 border-b border-[#252a34] space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 text-[#68707d] absolute left-3 top-2.5" />
            <input
              ref={inputRef}
              type="text"
              maxLength={120}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search Switch games to add..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded bg-[#0e1014] border border-[#252a34] text-[#edeff2] placeholder:text-[#68707d] focus:outline-none focus:border-[#c94a43] transition-colors"
            />
          </div>

          <div className="flex items-center justify-end text-[11px]">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleExport}
                title="Export library JSON"
                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#252a34] bg-[#1c2028] text-[#9ba3b0] hover:text-[#edeff2] transition-colors"
              >
                <Download className="w-3 h-3" /> Export
              </button>
              <label className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#252a34] bg-[#1c2028] text-[#9ba3b0] hover:text-[#edeff2] cursor-pointer transition-colors">
                <Upload className="w-3 h-3" /> Import
                <input
                  type="file"
                  accept="application/json"
                  onChange={handleImportFile}
                  className="hidden"
                />
              </label>
            </div>
          </div>
        </div>

        <OverlayScrollArea className="flex-1" scrollClassName="p-4 space-y-5">
          <LibraryCatalogList
            isLoadingInitial={isLoadingInitial}
            isSearching={Boolean(query.trim())}
            games={catalogState.games}
            total={catalogState.total}
            hasMore={catalogState.hasMore}
            loadingMore={catalogState.loadingMore}
            pageLimit={PAGE_LIMIT}
            statusMap={statusMap}
            onSetStatus={onSetStatus}
            onLoadMore={handleLoadMore}
          />
          <LibraryExcludedList library={library} onRemove={onRemove} />
        </OverlayScrollArea>
      </aside>
    </div>
  );
}
