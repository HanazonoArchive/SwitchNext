"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { animate } from "animejs";
import {
  ArrowRight,
  Heart,
  Sparkles,
  X,
} from "lucide-react";
import { PLAY_MOOD_PRESETS } from "@/lib/storage/playMoodPresets";
import type { GameRecord, LibraryStatus } from "@/lib/types";
import { LazyCoverImage } from "./cards/LazyCoverImage";

interface OnboardingQuizProps {
  visible: boolean;
  isMounted: boolean;
  starterVibes: string[];
  lovedCount: number;
  libraryStatusMap: Map<number, LibraryStatus>;
  onUpdateVibes: (nextVibes: string[]) => void;
  onToggleLove: (game: GameRecord) => void;
  onStartNow: () => void;
  onDismiss: () => void;
  onReopen: () => void;
}

export function OnboardingQuiz({
  visible,
  isMounted,
  starterVibes,
  lovedCount,
  libraryStatusMap,
  onUpdateVibes,
  onToggleLove,
  onStartNow,
  onDismiss,
  onReopen,
}: OnboardingQuizProps) {
  const bannerRef = useRef<HTMLElement>(null);
  const [anchorPool, setAnchorPool] = useState<GameRecord[]>([]);
  const [anchorsLoading, setAnchorsLoading] = useState(false);
  const [anchorsLoaded, setAnchorsLoaded] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const showCalibration = visible || manualOpen;

  useEffect(() => {
    if (!showCalibration || !bannerRef.current) return;
    const anim = animate(bannerRef.current, {
      opacity: [0, 1],
      translateY: [-6, 0],
      duration: 240,
      ease: "out(3)",
    });
    return () => {
      anim.pause();
    };
  }, [showCalibration]);

  useEffect(() => {
    if (!showCalibration || anchorsLoaded) return;
    const controller = new AbortController();
    let active = true;

    const loadAnchors = async () => {
      setAnchorsLoading(true);
      try {
        const res = await fetch(
          "/api/games?hideSlop=true&sort=quality&limit=24",
          { signal: controller.signal }
        );
        if (!res.ok) return;
        const json = (await res.json()) as { games?: GameRecord[] };
        if (!active || !Array.isArray(json.games)) return;

        const seenCanon = new Set<string>();
        const cleanPool: GameRecord[] = [];
        for (const g of json.games) {
          if (!g.coverUrl || seenCanon.has(g.canonicalGameId)) continue;
          seenCanon.add(g.canonicalGameId);
          cleanPool.push(g);
        }
        setAnchorPool(cleanPool);
      } catch {
        // Silent graceful degradation if offline or aborted
      } finally {
        if (active) {
          setAnchorsLoading(false);
          setAnchorsLoaded(true);
        }
      }
    };

    void loadAnchors();
    return () => {
      active = false;
      controller.abort();
    };
  }, [showCalibration, anchorsLoaded]);

  const activeVibeSet = useMemo(
    () => new Set(starterVibes.map((v) => v.toLowerCase())),
    [starterVibes]
  );

  const visibleAnchors = useMemo(() => {
    return anchorPool
      .filter((g) => {
        const st = libraryStatusMap.get(g.id);
        return st !== "owned" && st !== "disliked";
      })
      .slice(0, 6);
  }, [anchorPool, libraryStatusMap]);

  if (!isMounted) return null;

  const toggleMoodPreset = (presetVibes: string[]) => {
    const lowerPreset = presetVibes.map((v) => v.toLowerCase());
    const isPresetActive = lowerPreset.every((v) => activeVibeSet.has(v));
    if (isPresetActive) {
      const toRemove = new Set(lowerPreset);
      onUpdateVibes(
        starterVibes.filter((v) => !toRemove.has(v.toLowerCase()))
      );
      return;
    }

    const merged: string[] = [];
    const seen = new Set<string>();
    for (const v of [...starterVibes, ...presetVibes]) {
      const key = v.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(v);
    }
    onUpdateVibes(merged.slice(0, 8));
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 py-0.5">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span className="text-[11px] font-mono uppercase tracking-wider text-[#8e96a4] mr-1">
            Mood
          </span>
          {PLAY_MOOD_PRESETS.map((preset) => {
            const active = preset.vibes.every((v) =>
              activeVibeSet.has(v.toLowerCase())
            );
            return (
              <button
                key={preset.id}
                type="button"
                title={preset.hint}
                onClick={() => toggleMoodPreset(preset.vibes)}
                className={`px-2.5 py-1 text-[11.5px] rounded-full border transition-colors ${
                  active
                    ? "bg-[#c94a43]/15 border-[#c94a43]/60 text-[#f4b1ad] font-medium"
                    : "bg-[#15181e] border-[#252a34] hover:border-[#3c4454] text-[#9ba3b0] hover:text-[#edeff2]"
                }`}
              >
                {preset.label}
              </button>
            );
          })}
          {starterVibes.length > 0 && (
            <button
              type="button"
              onClick={() => onUpdateVibes([])}
              className="px-2 py-1 text-[11px] text-[#68707d] hover:text-[#edeff2] transition-colors"
            >
              Clear
            </button>
          )}
        </div>

        {!showCalibration && (
          <button
            type="button"
            onClick={() => {
              onReopen();
              if (libraryStatusMap.size > 0) setManualOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-mono rounded border border-[#252a34] bg-[#15181e] hover:border-[#3c4454] text-[#9ba3b0] hover:text-[#edeff2] transition-colors shrink-0"
          >
            <Heart className="w-3 h-3 text-[#c94a43]" />
            {lovedCount > 0 ? `Tune Favorites (${lovedCount})` : "Pick Favorites"}
          </button>
        )}
      </div>

      {showCalibration && (
        <section
          ref={bannerRef}
          className="p-3.5 sm:p-4 rounded-md bg-[#15181e] border border-[#252a34] space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#9ba3b0]">
                <Sparkles className="w-3.5 h-3.5 text-[#c94a43]" />
                Quick Taste Calibration
                {lovedCount > 0 && (
                  <span className="ml-1 text-[11px] text-[#f08b86] tabular-nums">
                    {lovedCount} loved
                  </span>
                )}
              </div>
              <p className="text-xs text-[#9ba3b0]">
                Tap{" "}
                <Heart
                  className="inline w-3.5 h-3.5 mx-0.5 text-[#c94a43] fill-[#c94a43] align-[-2px]"
                  aria-hidden="true"
                />{" "}
                on a game you already enjoy to tune every shelf and match score right away.
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onStartNow}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded bg-[#1c2028] hover:bg-[#252a34] border border-[#323947] text-[#edeff2] transition-colors"
              >
                Full Library <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setManualOpen(false);
                  onDismiss();
                }}
                className="p-1.5 rounded hover:bg-[#1c2028] text-[#68707d] hover:text-[#edeff2] transition-colors"
                title="Hide anchor picker"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {anchorsLoading && visibleAnchors.length === 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div
                  key={idx}
                  className="rounded border border-[#252a34] bg-[#0e1014] p-2 space-y-2 animate-pulse"
                >
                  <div className="aspect-video rounded bg-[#1c2028]" />
                  <div className="h-3 w-3/4 rounded bg-[#1c2028]" />
                </div>
              ))}
            </div>
          ) : (
            visibleAnchors.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                {visibleAnchors.map((game) => {
                  const isLoved = libraryStatusMap.get(game.id) === "loved";
                  return (
                    <button
                      key={game.id}
                      type="button"
                      onClick={() => onToggleLove(game)}
                      className={`group text-left rounded border p-2 transition-colors flex flex-col gap-1.5 ${
                        isLoved
                          ? "bg-[#c94a43]/10 border-[#c94a43]/60"
                          : "bg-[#0e1014] border-[#252a34] hover:border-[#3c4454]"
                      }`}
                    >
                      <LazyCoverImage
                        title={game.title}
                        publisherName={game.publisherName}
                        coverUrl={game.coverUrl}
                        wrapperClass="w-full aspect-video rounded border border-[#252a34] bg-[#15181e]"
                        sizes="(max-width: 640px) 45vw, (max-width: 1024px) 30vw, 180px"
                      />
                      <div className="flex items-center justify-between gap-1.5 min-w-0">
                        <div className="min-w-0">
                          <div className="text-[11.5px] font-medium text-[#edeff2] truncate">
                            {game.title}
                          </div>
                          <div className="text-[10px] text-[#68707d] truncate">
                            {game.genres[0] || "Switch"}
                          </div>
                        </div>
                        <Heart
                          className={`w-3.5 h-3.5 shrink-0 transition-colors ${
                            isLoved
                              ? "text-[#c94a43] fill-[#c94a43]"
                              : "text-[#68707d] group-hover:text-[#edeff2]"
                          }`}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )
          )}
        </section>
      )}
    </div>
  );
}
