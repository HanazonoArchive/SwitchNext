"use client";

import { Trash2 } from "lucide-react";
import type { LibraryEntry } from "@/lib/types";

export function LibraryExcludedList({
  library,
  onRemove,
}: {
  library: LibraryEntry[];
  onRemove: (gameId: number) => void;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-mono uppercase tracking-wider text-[#68707d]">
          Excluded From Buy-Next ({library.length})
        </span>
        <span className="text-[11px] text-[#68707d]">
          Includes Deluxe / Switch 2 editions
        </span>
      </div>
      {library.length === 0 ? (
        <p className="text-xs text-[#68707d] py-3 border border-dashed border-[#252a34] rounded text-center">
          No games added yet. Mark games above to exclude them and calibrate your
          taste.
        </p>
      ) : (
        <div className="divide-y divide-[#252a34] border border-[#252a34] rounded bg-[#0e1014]">
          {library.map((entry) => (
            <div
              key={entry.gameId}
              className="flex items-center justify-between px-3 py-2 text-xs"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`text-[10px] font-mono uppercase px-1.5 py-0.5 rounded border ${
                    entry.status === "loved"
                      ? "border-[#c94a43]/50 text-[#c94a43]"
                      : entry.status === "disliked"
                        ? "border-[#d99b38]/50 text-[#d99b38]"
                        : "border-[#252a34] text-[#3fb978]"
                  }`}
                >
                  {entry.status}
                </span>
                <span className="text-[#edeff2] truncate">{entry.title}</span>
              </div>
              <button
                type="button"
                onClick={() => onRemove(entry.gameId)}
                className="p-1 text-[#68707d] hover:text-[#c94a43] transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
