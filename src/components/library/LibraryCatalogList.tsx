"use client";

import Link from "next/link";
import { Check, Heart } from "lucide-react";
import { buildGameUrl } from "@/lib/navigation/browseParams";
import type { GameRecord, LibraryStatus } from "@/lib/types";
import { LoadingScreen } from "../LoadingScreen";

export function LibraryCatalogList({
  isLoadingInitial,
  isSearching = false,
  games,
  total,
  hasMore,
  loadingMore,
  pageLimit,
  statusMap,
  onSetStatus,
  onLoadMore,
}: {
  isLoadingInitial: boolean;
  isSearching?: boolean;
  games: GameRecord[];
  total: number;
  hasMore: boolean;
  loadingMore: boolean;
  pageLimit: number;
  statusMap: Map<number, LibraryStatus>;
  onSetStatus: (game: GameRecord, status: LibraryStatus) => void;
  onLoadMore: () => void;
}) {
  const remainingCount = Math.max(0, total - games.length);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-[#68707d]">
        <span>
          {isLoadingInitial
            ? isSearching
              ? "Searching Catalog..."
              : "Loading Top Switch Games..."
            : isSearching
              ? `Matching Games (${games.length} of ${total} shown)`
              : `Popular Switch Games (${games.length} of ${total} shown)`}
        </span>
      </div>

      {isLoadingInitial ? (
        <LoadingScreen
          compact
          label={
            isSearching
              ? "Searching Nintendo Switch catalog..."
              : "Loading popular Nintendo Switch titles..."
          }
          detail="Indexing verified editions for your library"
        />
      ) : games.length === 0 ? (
        <p className="text-xs text-[#68707d] py-4 border border-dashed border-[#252a34] rounded text-center">
          No games matched your search.
        </p>
      ) : (
        <>
          <div className="divide-y divide-[#252a34] border border-[#252a34] rounded bg-[#0e1014]">
            {games.map((g) => {
              const st = statusMap.get(g.id);
              return (
                <div
                  key={g.id}
                  className="library-row-anim flex items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <Link
                      href={buildGameUrl(g.slug)}
                      className="text-[#edeff2] hover:text-white hover:underline truncate block"
                    >
                      {g.title}
                    </Link>
                    <p className="text-[11px] text-[#68707d] truncate">
                      {g.publisherName || "Unknown"} | {g.firstReleaseYear ?? "—"}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onSetStatus(g, "loved")}
                      className={`px-2 py-1 rounded border text-[11px] inline-flex items-center gap-1 transition-colors ${
                        st === "loved"
                          ? "bg-[#c94a43] border-[#c94a43] text-white"
                          : "bg-[#15181e] border-[#252a34] text-[#9ba3b0] hover:text-[#edeff2]"
                      }`}
                    >
                      <Heart className="w-3 h-3" /> Loved
                    </button>
                    <button
                      type="button"
                      onClick={() => onSetStatus(g, "owned")}
                      className={`px-2 py-1 rounded border text-[11px] inline-flex items-center gap-1 transition-colors ${
                        st === "owned"
                          ? "bg-[#252a34] border-[#3c4454] text-[#3fb978]"
                          : "bg-[#15181e] border-[#252a34] text-[#9ba3b0] hover:text-[#edeff2]"
                      }`}
                    >
                      <Check className="w-3 h-3" /> Own
                    </button>
                    <button
                      type="button"
                      onClick={() => onSetStatus(g, "disliked")}
                      className={`px-2 py-1 rounded border text-[11px] transition-colors ${
                        st === "disliked"
                          ? "bg-[#252a34] border-[#d99b38] text-[#d99b38]"
                          : "bg-[#15181e] border-[#252a34] text-[#68707d] hover:text-[#9ba3b0]"
                      }`}
                    >
                      Skip
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {hasMore && (
            <button
              type="button"
              onClick={onLoadMore}
              disabled={loadingMore}
              className="w-full py-2 px-3 rounded border border-[#252a34] bg-[#1c2028] hover:border-[#3c4454] text-xs font-medium text-[#edeff2] disabled:opacity-60 transition-colors"
            >
              {loadingMore
                ? "Loading next 30 games..."
                : `Load ${Math.min(pageLimit, remainingCount)} More (${remainingCount} remaining)`}
            </button>
          )}
        </>
      )}
    </div>
  );
}
