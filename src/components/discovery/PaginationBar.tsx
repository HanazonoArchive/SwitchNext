"use client";

import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

function buildPageList(
  current: number,
  total: number
): Array<number | "ellipsis"> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, idx) => idx + 1);
  }
  const pages: Array<number | "ellipsis"> = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);
  if (left > 2) pages.push("ellipsis");
  for (let p = left; p <= right; p++) pages.push(p);
  if (right < total - 1) pages.push("ellipsis");
  pages.push(total);
  return pages;
}

export function PaginationBar({
  currentPage,
  totalPages,
  rangeStart,
  rangeEnd,
  browseTotalCount,
  onGoToPage,
  buildPageHref,
}: {
  currentPage: number;
  totalPages: number;
  rangeStart: number;
  rangeEnd: number;
  browseTotalCount: number;
  onGoToPage: (targetPage: number) => void;
  buildPageHref?: (targetPage: number) => string;
}) {
  if (totalPages <= 1) return null;

  const navBtnClass =
    "inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#252a34] bg-[#15181e] hover:border-[#3c4454] text-[#edeff2] transition-colors";

  const renderPageButton = (entry: number) => {
    const className = `min-w-8 px-2.5 py-1.5 rounded border font-mono tabular-nums text-center transition-colors ${
      entry === currentPage
        ? "bg-[#c94a43] border-[#c94a43] text-white font-medium"
        : "border-[#252a34] bg-[#15181e] hover:border-[#3c4454] text-[#9ba3b0] hover:text-[#edeff2]"
    }`;

    if (buildPageHref && entry !== currentPage) {
      return (
        <Link
          key={entry}
          href={buildPageHref(entry)}
          onClick={() => onGoToPage(entry)}
          className={className}
        >
          {entry}
        </Link>
      );
    }
    return (
      <button
        key={entry}
        type="button"
        onClick={() => onGoToPage(entry)}
        aria-current={entry === currentPage ? "page" : undefined}
        className={className}
      >
        {entry}
      </button>
    );
  };

  return (
    <nav
      aria-label="Catalog pagination"
      className="pt-4 border-t border-[#252a34] flex flex-wrap items-center justify-between gap-3 text-xs"
    >
      <span className="font-mono tabular-nums text-[11px] text-[#68707d]">
        Showing {rangeStart}–{rangeEnd} of {browseTotalCount} | Page{" "}
        {currentPage} of {totalPages}
      </span>

      <div className="flex items-center gap-1">
        {buildPageHref && currentPage > 1 ? (
          <Link
            href={buildPageHref(currentPage - 1)}
            onClick={() => onGoToPage(currentPage - 1)}
            className={navBtnClass}
          >
            <ChevronLeft className="w-3.5 h-3.5" /> Prev
          </Link>
        ) : (
          <button
            type="button"
            onClick={() => onGoToPage(currentPage - 1)}
            disabled={currentPage <= 1}
            className={`${navBtnClass} disabled:opacity-40 disabled:pointer-events-none`}
          >
            <ChevronLeft className="w-3.5 h-3.5" /> Prev
          </button>
        )}

        {buildPageList(currentPage, totalPages).map((entry, idx) =>
          entry === "ellipsis" ? (
            <span key={`e-${idx}`} className="px-2 text-[#68707d] select-none">
              …
            </span>
          ) : (
            renderPageButton(entry)
          )
        )}

        {buildPageHref && currentPage < totalPages ? (
          <Link
            href={buildPageHref(currentPage + 1)}
            onClick={() => onGoToPage(currentPage + 1)}
            className={navBtnClass}
          >
            Next <ChevronRight className="w-3.5 h-3.5" />
          </Link>
        ) : (
          <button
            type="button"
            onClick={() => onGoToPage(currentPage + 1)}
            disabled={currentPage >= totalPages}
            className={`${navBtnClass} disabled:opacity-40 disabled:pointer-events-none`}
          >
            Next <ChevronRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </nav>
  );
}
