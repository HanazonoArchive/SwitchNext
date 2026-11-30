"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { CuratedPick, GameRecord, LibraryStatus } from "@/lib/types";
import { GameCard } from "./GameCard";

interface ShelfCarouselProps {
  title: string;
  subtitle: string;
  picks: CuratedPick[];
  showMatchBadge?: boolean;
  countryCode?: string;
  fxRates?: Record<string, number>;
  onSelect: (game: GameRecord) => void;
  onLibraryAction: (game: GameRecord, status: LibraryStatus) => void;
}

export function ShelfCarousel({
  title,
  subtitle,
  picks,
  showMatchBadge = false,
  countryCode,
  fxRates,
  onSelect,
  onLibraryAction,
}: ShelfCarouselProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [navState, setNavState] = useState({ canLeft: false, canRight: false });

  const updateNav = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    const canLeft = el.scrollLeft > 4;
    const canRight = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setNavState((prev) =>
      prev.canLeft === canLeft && prev.canRight === canRight
        ? prev
        : { canLeft, canRight }
    );
  }, []);

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const raf = requestAnimationFrame(updateNav);
    const ro = new ResizeObserver(updateNav);
    ro.observe(el);
    el.addEventListener("scroll", updateNav, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      el.removeEventListener("scroll", updateNav);
    };
  }, [picks, updateNav]);

  const scrollByDirection = (dir: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    const step =
      el.clientWidth >= 600
        ? el.clientWidth + 14
        : Math.max(260, Math.round(el.clientWidth * 0.85));
    el.scrollBy({ left: dir * step, behavior: "smooth" });
  };

  return (
    <section className="space-y-3">
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold tracking-tight text-[#edeff2]">
            {title}
          </h2>
          <p className="text-xs text-[#68707d] truncate">{subtitle}</p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => scrollByDirection(-1)}
            disabled={!navState.canLeft}
            aria-label={`Scroll ${title} left`}
            title="Previous games"
            className={`w-8 h-8 rounded border flex items-center justify-center transition-colors ${
              navState.canLeft
                ? "border-[#252a34] bg-[#15181e] hover:border-[#3c4454] hover:bg-[#1c2028] text-[#edeff2]"
                : "border-[#252a34]/50 bg-[#0e1014] text-[#68707d]/40 cursor-not-allowed"
            }`}
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => scrollByDirection(1)}
            disabled={!navState.canRight}
            aria-label={`Scroll ${title} right`}
            title="Next games"
            className={`w-8 h-8 rounded border flex items-center justify-center transition-colors ${
              navState.canRight
                ? "border-[#252a34] bg-[#15181e] hover:border-[#3c4454] hover:bg-[#1c2028] text-[#edeff2]"
                : "border-[#252a34]/50 bg-[#0e1014] text-[#68707d]/40 cursor-not-allowed"
            }`}
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div
        ref={trackRef}
        className="overlay-scroll-host flex gap-3.5 overflow-x-auto snap-x snap-mandatory scroll-smooth pb-1"
      >
        {picks.map((pick) => (
          <div
            key={pick.game.id}
            className="w-[82%] sm:w-[calc((100%-0.875rem)/2)] lg:w-[calc((100%-2.625rem)/4)] shrink-0 snap-start flex"
          >
            <GameCard
              game={pick.game}
              scores={pick.scores}
              pulledBy={pick.pulledBy}
              fitSummary={pick.fitSummary}
              caveat={pick.caveat}
              showMatchBadge={showMatchBadge}
              viewMode="tile"
              countryCode={countryCode}
              fxRates={fxRates}
              onSelect={onSelect}
              onLibraryAction={onLibraryAction}
            />
          </div>
        ))}
      </div>
    </section>
  );
}
