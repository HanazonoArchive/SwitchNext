"use client";

import { useState } from "react";
import Image from "next/image";
import { Check, Heart, X } from "lucide-react";
import { getOptimizedCoverUrl } from "@/lib/coverUrl";
import type { GameRecord, LibraryStatus } from "@/lib/types";
import { formatOriginLabel, formatTierLabel } from "./dossierFormatters";

export function DossierHero({
  game,
  libraryStatus,
  onLibraryAction,
  onAfterAction,
}: {
  game: GameRecord;
  libraryStatus?: LibraryStatus;
  onLibraryAction: (game: GameRecord, status: LibraryStatus) => void;
  onAfterAction?: () => void;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const optimized = getOptimizedCoverUrl(game.coverUrl, 640);
  const coverSrc =
    failedUrl && failedUrl === optimized && game.coverUrl !== optimized
      ? game.coverUrl
      : optimized;

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row gap-4 sm:gap-5">
        <div className="relative w-full sm:w-64 md:w-72 aspect-video shrink-0 rounded-md border border-[#252a34] bg-[#0b0d11] overflow-hidden self-start">
          {coverSrc && failedUrl !== coverSrc ? (
            <Image
              src={coverSrc}
              alt={game.title}
              fill
              unoptimized
              loading="eager"
              decoding="async"
              sizes="(max-width: 640px) 100vw, 288px"
              onError={() => setFailedUrl(coverSrc)}
              className="object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-xs text-[#68707d] font-mono">
              No Art
            </div>
          )}
        </div>

        <div className="flex-1 min-w-0 flex flex-col justify-between gap-3 py-0.5">
          <dl className="grid grid-cols-[72px_1fr] gap-x-3 gap-y-2 text-xs items-baseline">
            <dt className="text-[11px] font-mono text-[#68707d]">Publisher</dt>
            <dd
              className="text-[#edeff2] truncate"
              title={game.publisherName || "Unknown"}
            >
              {game.publisherName || "Unknown"}
            </dd>

            <dt className="text-[11px] font-mono text-[#68707d]">Released</dt>
            <dd className="text-[#edeff2] tabular-nums">
              {game.switchReleaseYear ?? game.firstReleaseYear ?? "—"}
              {game.firstReleaseYear &&
                game.switchReleaseYear &&
                game.firstReleaseYear !== game.switchReleaseYear && (
                  <span className="text-[#68707d]">
                    {" "}
                    | Orig. {game.firstReleaseYear}
                  </span>
                )}
            </dd>

            <dt className="text-[11px] font-mono text-[#68707d]">Release</dt>
            <dd className="text-[#9ba3b0]">
              {formatTierLabel(game.productionTier)} |{" "}
              {formatOriginLabel(game.releaseOrigin)}
            </dd>
          </dl>

          {(game.hasPhysical ||
            game.hasDemo ||
            game.hasSwitch2Upgrade ||
            game.isCloudVersion) && (
            <div className="flex flex-wrap gap-1.5">
              {game.hasPhysical && (
                <span className="px-1.5 py-0.5 text-[10px] font-mono border border-[#252a34] bg-[#1c2028] text-[#9ba3b0] rounded">
                  Physical
                </span>
              )}
              {game.hasDemo && (
                <span className="px-1.5 py-0.5 text-[10px] font-mono border border-[#252a34] bg-[#1c2028] text-[#3fb978] rounded">
                  Free Demo
                </span>
              )}
              {game.hasSwitch2Upgrade && (
                <span className="px-1.5 py-0.5 text-[10px] font-mono border border-[#252a34] bg-[#1c2028] text-[#edeff2] rounded">
                  Switch 2 Upgrade
                </span>
              )}
              {game.isCloudVersion && (
                <span className="px-1.5 py-0.5 text-[10px] font-mono border border-[#252a34] bg-[#1c2028] text-[#d99b38] rounded">
                  Cloud Only
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={() => {
            onLibraryAction(game, "loved");
            onAfterAction?.();
          }}
          className={`flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium rounded border transition-colors ${
            libraryStatus === "loved"
              ? "border-[#c94a43] bg-[#c94a43]/20 text-white"
              : "border-[#252a34] bg-[#15181e] hover:border-[#c94a43] text-[#edeff2]"
          }`}
        >
          <Heart className="w-3.5 h-3.5 text-[#c94a43]" /> Loved
        </button>
        <button
          type="button"
          onClick={() => {
            onLibraryAction(game, "owned");
            onAfterAction?.();
          }}
          className={`flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium rounded border transition-colors ${
            libraryStatus === "owned"
              ? "border-[#3fb978] bg-[#3fb978]/15 text-[#edeff2]"
              : "border-[#252a34] bg-[#15181e] hover:border-[#3c4454] text-[#edeff2]"
          }`}
        >
          <Check className="w-3.5 h-3.5 text-[#3fb978]" /> Own It
        </button>
        <button
          type="button"
          onClick={() => {
            onLibraryAction(game, "disliked");
            onAfterAction?.();
          }}
          className={`flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium rounded border transition-colors ${
            libraryStatus === "disliked"
              ? "border-[#d99b38] bg-[#d99b38]/15 text-[#d99b38]"
              : "border-[#252a34] bg-[#15181e] hover:border-[#3c4454] text-[#9ba3b0]"
          }`}
        >
          <X className="w-3.5 h-3.5" /> Skip
        </button>
      </div>
    </div>
  );
}
