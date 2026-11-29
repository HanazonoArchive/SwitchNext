"use client";

import { Check, Heart, X } from "lucide-react";
import type { GameRecord, LibraryStatus } from "@/lib/types";

export function CardStatusChips({
  game,
  libraryStatus,
  isJpImport,
}: {
  game: GameRecord;
  libraryStatus?: LibraryStatus;
  isJpImport: boolean;
}) {
  return (
    <div className="flex items-center gap-1 flex-wrap">
      {libraryStatus && (
        <span
          className={`px-1.5 py-0.5 text-[10px] font-mono uppercase tracking-tight bg-[#0e1014]/90 border rounded ${
            libraryStatus === "loved"
              ? "text-[#c94a43] border-[#c94a43]/60"
              : libraryStatus === "owned"
                ? "text-[#3fb978] border-[#3fb978]/60"
                : "text-[#9ba3b0] border-[#323947]"
          }`}
        >
          {libraryStatus}
        </span>
      )}
      {game.hasSwitch2Upgrade && (
        <span className="px-1.5 py-0.5 text-[10px] font-mono tracking-tight bg-[#0e1014]/90 text-[#edeff2] border border-[#323947] rounded">
          NS2 UPG
        </span>
      )}
      {isJpImport && (
        <span className="px-1.5 py-0.5 text-[10px] font-mono tracking-tight bg-[#0e1014]/90 text-[#d99b38] border border-[#323947] rounded">
          {game.supportsEnglish ? "JP | ENG" : "JP ONLY"}
        </span>
      )}
      {game.hasDemo && (
        <span className="px-1.5 py-0.5 text-[10px] font-mono tracking-tight bg-[#0e1014]/90 text-[#3fb978] border border-[#323947] rounded">
          DEMO
        </span>
      )}
    </div>
  );
}

export function CardActionButtons({
  game,
  alwaysVisible = false,
  onLibraryAction,
}: {
  game: GameRecord;
  alwaysVisible?: boolean;
  onLibraryAction: (game: GameRecord, status: LibraryStatus) => void;
}) {
  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className={`flex items-center gap-1 ${
        alwaysVisible
          ? ""
          : "opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
      }`}
    >
      <button
        type="button"
        title="Mark Loved (boosts similar games)"
        onClick={() => onLibraryAction(game, "loved")}
        className="p-1.5 rounded bg-[#0e1014]/90 hover:bg-[#c94a43] text-[#edeff2] border border-[#323947] transition-colors"
      >
        <Heart className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        title="Already Own (exclude from buy-next)"
        onClick={() => onLibraryAction(game, "owned")}
        className="p-1.5 rounded bg-[#0e1014]/90 hover:bg-[#252a34] text-[#edeff2] border border-[#323947] transition-colors"
      >
        <Check className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        title="Not Interested (exclude & downweight)"
        onClick={() => onLibraryAction(game, "disliked")}
        className="p-1.5 rounded bg-[#0e1014]/90 hover:bg-[#252a34] text-[#9ba3b0] border border-[#323947] transition-colors"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
