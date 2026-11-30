"use client";

import { Clock } from "lucide-react";
import { CardActionButtons, CardStatusChips } from "./CardPrimitives";
import { LazyCoverImage } from "./LazyCoverImage";
import type { VariantCardProps } from "./VariantCardProps";

export function GameCardList({
  game,
  vm,
  libraryStatus,
  onSelect,
  onLibraryAction,
}: VariantCardProps) {
  return (
    <article
      onClick={() => onSelect(game)}
      className="game-card-anim group w-full flex items-center gap-3.5 px-3 py-2.5 bg-[#15181e] border border-[#252a34] hover:border-[#3c4454] rounded-md cursor-pointer transition-colors"
    >
      <LazyCoverImage
        title={game.title}
        publisherName={game.publisherName}
        coverUrl={game.coverUrl}
        wrapperClass="w-28 sm:w-40 aspect-video shrink-0 rounded border border-[#252a34] bg-[#0b0d11]"
        sizes="(max-width: 640px) 112px, 160px"
      />

      <div className="flex-1 min-w-0 space-y-1">
        <div className="flex items-center gap-2 flex-wrap">
          <h3 className="text-[14.5px] font-semibold text-[#edeff2] group-hover:text-white truncate">
            {game.title}
          </h3>
          <CardStatusChips
            game={game}
            libraryStatus={libraryStatus}
            isJpImport={vm.isJpImport}
          />
          {vm.tasteMatchBadge && vm.tasteMatchStyle && (
            <span
              className={`px-1.5 py-0.5 text-[10.5px] font-mono font-semibold tabular-nums bg-[#0e1014]/90 border border-[#252a34] rounded shrink-0 ${vm.tasteMatchStyle.textClass}`}
            >
              {vm.tasteMatchBadge}
            </span>
          )}
        </div>

        <p className="text-[11.5px] text-[#7c8594] truncate">
          {game.publisherName || "Unknown"} · {vm.yearLabel}
          {game.genres.length > 0
            ? ` · ${game.genres.slice(0, 3).join(", ")}`
            : ""}
        </p>

        <p className="text-xs text-[#9ba3b0] line-clamp-1">{vm.signalText}</p>

        {vm.caveatText && (
          <p className="text-[11px] text-[#d99b38]/90 line-clamp-1">
            {vm.caveatText}
          </p>
        )}

        <div className="flex md:hidden items-center gap-2 pt-0.5 font-mono tabular-nums text-[11px]">
          <span
            title="Weighted quality score out of 100"
            className={`inline-flex items-center px-1.5 py-0.5 rounded border font-bold leading-none ${vm.ratingStyle.badgeClass}`}
          >
            {vm.ratingDisplay}
          </span>
          <span className="inline-flex items-center gap-1 text-[#9ba3b0]">
            <Clock className="w-3 h-3 text-[#68707d]" />
            {vm.playtimeLabel}
          </span>
          <span className="text-[#323947]">|</span>
          <span
            className={
              vm.isSale ? "text-[#3fb978] font-semibold" : "text-[#c8cfd9]"
            }
          >
            {vm.priceLabel}
          </span>
        </div>
      </div>

      <div className="hidden md:flex items-center gap-3.5 shrink-0 font-mono tabular-nums text-xs">
        <div
          title="Estimated main story completion time"
          className="w-16 flex items-center justify-end gap-1 text-[#9ba3b0]"
        >
          <Clock className="w-3.5 h-3.5 text-[#68707d] shrink-0" />
          <span>{vm.playtimeLabel}</span>
        </div>

        <span className="h-5 w-px bg-[#252a34]" aria-hidden="true" />

        <div className="w-28 text-right truncate">
          <span
            className={
              vm.isSale
                ? "text-[#3fb978] font-semibold"
                : game.isDelisted
                  ? "text-[#9ba3b0]"
                  : "text-[#edeff2]"
            }
          >
            {vm.priceLabel}
          </span>
        </div>

        <span
          title="Weighted quality score out of 100"
          className={`w-9 h-8 rounded border flex items-center justify-center text-sm font-bold leading-none ${vm.ratingStyle.badgeClass}`}
        >
          {vm.ratingDisplay}
        </span>
      </div>

      <div className="shrink-0 pl-2 border-l border-[#252a34]/80">
        <CardActionButtons
          game={game}
          alwaysVisible={true}
          onLibraryAction={onLibraryAction}
        />
      </div>
    </article>
  );
}
