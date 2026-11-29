"use client";

import type { ViewMode } from "@/lib/types";

export function DiscoverySkeleton({ viewMode }: { viewMode: ViewMode }) {
  if (viewMode === "list") {
    return (
      <div
        className="flex flex-col gap-2.5"
        aria-busy="true"
        aria-label="Loading games"
      >
        {Array.from({ length: 8 }).map((_, idx) => (
          <div
            key={idx}
            className="h-24 rounded-md border border-[#252a34] bg-[#15181e]"
          />
        ))}
      </div>
    );
  }

  if (viewMode === "detailed") {
    return (
      <div
        className="grid grid-cols-1 2xl:grid-cols-2 gap-3.5"
        aria-busy="true"
        aria-label="Loading games"
      >
        {Array.from({ length: 6 }).map((_, idx) => (
          <div
            key={idx}
            className="h-44 rounded-md border border-[#252a34] bg-[#15181e]"
          />
        ))}
      </div>
    );
  }

  return (
    <div
      className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-3.5"
      aria-busy="true"
      aria-label="Loading games"
    >
      {Array.from({ length: 12 }).map((_, idx) => (
        <div
          key={idx}
          className="h-[285px] rounded-md border border-[#252a34] bg-[#15181e]"
        />
      ))}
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
