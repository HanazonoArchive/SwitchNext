"use client";

import type { ViewMode } from "@/lib/types";

const SKELETON_LAYOUTS: Record<
  ViewMode,
  { gridClass: string; itemClass: string; count: number }
> = {
  list: {
    gridClass: "flex flex-col gap-2.5",
    itemClass: "h-[88px]",
    count: 10,
  },
  detailed: {
    gridClass: "grid grid-cols-1 xl:grid-cols-2 gap-4",
    itemClass: "h-[214px]",
    count: 8,
  },
  tile: {
    gridClass:
      "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5",
    itemClass: "h-[285px]",
    count: 16,
  },
};

export function DiscoverySkeleton({ viewMode }: { viewMode: ViewMode }) {
  const { gridClass, itemClass, count } = SKELETON_LAYOUTS[viewMode];

  return (
    <div aria-busy="true" aria-label="Loading games" className="space-y-3">
      <div className="flex items-center gap-2 text-xs text-[#9ba3b0]">
        <span className="inline-block w-2 h-2 rounded-full bg-[#c94a43] animate-pulse" />
        <span>Loading matching games...</span>
      </div>
      <div className={gridClass}>
        {Array.from({ length: count }).map((_, idx) => (
          <div
            key={idx}
            style={{ animationDelay: `${(idx % 5) * 90}ms` }}
            className={`${itemClass} rounded-md border border-[#252a34] skeleton-shimmer`}
          />
        ))}
      </div>
    </div>
  );
}

export function LibrarySkeletonRows({ count = 6 }: { count?: number }) {
  return (
    <div className="divide-y divide-[#252a34] border border-[#252a34] rounded bg-[#0e1014]">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="flex items-center justify-between gap-2 px-3 py-2.5"
        >
          <div className="space-y-1.5 flex-1">
            <div className="h-3.5 w-48 rounded skeleton-shimmer" />
            <div className="h-2.5 w-32 rounded skeleton-shimmer" />
          </div>
          <div className="flex gap-1">
            <div className="h-6 w-14 rounded skeleton-shimmer" />
            <div className="h-6 w-12 rounded skeleton-shimmer" />
            <div className="h-6 w-10 rounded skeleton-shimmer" />
          </div>
        </div>
      ))}
    </div>
  );
}
