"use client";

import { CardActionButtons, CardStatusChips } from "./CardPrimitives";
import { LazyCoverImage } from "./LazyCoverImage";
import type { VariantCardProps } from "./VariantCardProps";

export function GameCardTile({
  game,
  vm,
  libraryStatus,
  onSelect,
  onLibraryAction,
}: VariantCardProps) {
  return (
    <article
      onClick={() => onSelect(game)}
      className="game-card-anim group relative w-full h-full flex flex-col bg-[#15181e] border border-[#252a34] hover:border-[#3c4454] rounded-md overflow-hidden cursor-pointer transition-colors"
    >
      <div className="relative aspect-video w-full bg-[#0b0d11] border-b border-[#252a34] overflow-hidden">
        <LazyCoverImage
          title={game.title}
          publisherName={game.publisherName}
          coverUrl={game.coverUrl}
          wrapperClass="w-full h-full"
          sizes="(max-width: 768px) 100vw, 25vw"
        />

        <div className="absolute top-2 left-2">
          <CardStatusChips
            game={game}
            libraryStatus={libraryStatus}
            isJpImport={vm.isJpImport}
          />
        </div>

        {vm.tasteMatchBadge && vm.tasteMatchStyle && (
          <div className="absolute bottom-2 left-2">
            <span
              className={`px-1.5 py-0.5 text-[10px] font-mono font-semibold tracking-tight tabular-nums bg-[#0e1014]/90 border border-[#323947] rounded ${vm.tasteMatchStyle.textClass}`}
            >
              {vm.tasteMatchBadge}
            </span>
          </div>
        )}

        <div className="absolute bottom-2 right-2">
          <CardActionButtons
            game={game}
            alwaysVisible={false}
            onLibraryAction={onLibraryAction}
          />
        </div>
      </div>

      <div className="flex-1 flex flex-col p-3 gap-2">
        <div>
          <h3 className="text-[14px] font-medium leading-snug text-[#edeff2] line-clamp-1 group-hover:text-white">
            {game.title}
          </h3>
          <p className="text-[11px] text-[#68707d] truncate mt-0.5">
            {game.publisherName || "Unknown"} | {vm.yearLabel}
          </p>
        </div>

        <div className="flex items-center justify-between gap-3 text-[11.5px] font-mono tabular-nums pt-1.5 border-t border-[#252a34]">
          <div className="flex items-center gap-1.5 text-[#9ba3b0] min-w-0 truncate">
            <span
              title="Weighted critic and player rating out of 100"
              className={`inline-flex items-center px-1.5 py-0.5 rounded border font-bold leading-none shrink-0 ${vm.ratingStyle.badgeClass}`}
            >
              {vm.ratingDisplay}
            </span>
            <span className="text-[#323947]">|</span>
            <span title="Estimated main story completion time">
              {vm.playtimeLabel}
            </span>
          </div>
          <span
            className={`shrink-0 ${
              vm.isSale ? "text-[#3fb978] font-medium" : "text-[#9ba3b0]"
            }`}
          >
            {vm.priceLabel}
          </span>
        </div>

        <div className="flex-1 flex flex-col pt-1.5 border-t border-[#252a34]/70 gap-1.5 text-[11.5px] leading-snug">
          <p className="text-[#9ba3b0] line-clamp-2 min-h-[2.45em]">
            {vm.signalText}
          </p>
          <p
            className={`mt-auto line-clamp-1 min-h-[1.15em] ${
              vm.caveatText
                ? "text-[#d99b38]/90"
                : "text-transparent select-none"
            }`}
            aria-hidden={!vm.caveatText}
          >
            {vm.caveatText || "—"}
          </p>
        </div>
      </div>
    </article>
  );
}
