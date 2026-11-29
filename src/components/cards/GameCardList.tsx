"use client";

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
      className="game-card-anim group w-full flex items-center gap-3.5 p-2.5 bg-[#15181e] border border-[#252a34] hover:border-[#3c4454] rounded-md cursor-pointer transition-colors"
    >
      <LazyCoverImage
        title={game.title}
        publisherName={game.publisherName}
        coverUrl={game.coverUrl}
        wrapperClass="w-32 sm:w-40 aspect-video rounded border border-[#252a34]"
        sizes="160px"
      />

      <div className="flex-1 min-w-0 space-y-1">
        <div className="flex items-center gap-2 flex-wrap">
          <h3 className="text-sm font-medium text-[#edeff2] group-hover:text-white truncate">
            {game.title}
          </h3>
          <CardStatusChips
            game={game}
            libraryStatus={libraryStatus}
            isJpImport={vm.isJpImport}
          />
        </div>
        <p className="text-[11px] text-[#68707d] truncate">
          {game.publisherName || "Unknown"} | {vm.yearLabel}
          {game.genres.length > 0
            ? ` | ${game.genres.slice(0, 3).join(" | ")}`
            : ""}
        </p>
        <p className="text-xs text-[#9ba3b0] line-clamp-1">{vm.signalText}</p>
        {vm.caveatText && (
          <p className="text-[11px] text-[#d99b38]/90 line-clamp-1">
            {vm.caveatText}
          </p>
        )}
      </div>

      <div className="hidden md:flex flex-col items-end gap-1 shrink-0 font-mono tabular-nums text-xs pr-2">
        <div className="flex items-center gap-2 text-[#9ba3b0]">
          <span className="inline-flex items-center gap-1.5">
            <span>Rating</span>
            <span
              className={`inline-flex items-center px-1.5 py-0.5 rounded border font-bold leading-none ${vm.ratingStyle.badgeClass}`}
            >
              {vm.ratingDisplay}
            </span>
          </span>
          <span className="text-[#323947]">|</span>
          <span>{vm.playtimeLabel}</span>
        </div>
        <span
          className={
            vm.isSale ? "text-[#3fb978] font-medium" : "text-[#9ba3b0]"
          }
        >
          {vm.priceLabel}
        </span>
      </div>

      <div className="shrink-0">
        <CardActionButtons
          game={game}
          alwaysVisible={true}
          onLibraryAction={onLibraryAction}
        />
      </div>
    </article>
  );
}
