"use client";

import { X } from "lucide-react";

interface SearchStatusBarProps {
  visible: boolean;
  trimmedPrompt: string;
  browseTotalCount: number;
  hasData: boolean;
  loading: boolean;
  onClearSearch: () => void;
}

/**
 * Displays the active search term chip with an inline clear button and current match count.
 */
export function SearchStatusBar({
  visible,
  trimmedPrompt,
  browseTotalCount,
  hasData,
  loading,
  onClearSearch,
}: SearchStatusBarProps) {
  if (!visible || !trimmedPrompt) return null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
      <button
        type="button"
        onClick={onClearSearch}
        className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-transparent hover:bg-[#1c2028] text-[#edeff2] transition-colors"
      >
        <span>Search: &ldquo;{trimmedPrompt}&rdquo;</span>
        <X className="w-3 h-3 text-[#68707d]" />
      </button>

      {hasData && !loading && (
        <span className="font-mono tabular-nums text-[#68707d]">
          {browseTotalCount} {browseTotalCount === 1 ? "match" : "matches"}
        </span>
      )}
    </div>
  );
}
