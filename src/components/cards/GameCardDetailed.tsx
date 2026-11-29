"use client";

import { CardActionButtons, CardStatusChips } from "./CardPrimitives";
import { LazyCoverImage } from "./LazyCoverImage";
import type { VariantCardProps } from "./VariantCardProps";

export function GameCardDetailed({
  game,
  vm,
  libraryStatus,
  onSelect,
  onLibraryAction,
}: VariantCardProps) {
  return (
    <article
      onClick={() => onSelect(game)}
      className="game-card-anim group w-full flex flex-col sm:flex-row gap-4 p-3.5 bg-[#15181e] border border-[#252a34] hover:border-[#3c4454] rounded-md cursor-pointer transition-colors"
    >
      <div className="sm:w-56 shrink-0 space-y-2">
        <div className="relative">
          <LazyCoverImage
            title={game.title}
            publisherName={game.publisherName}
            coverUrl={game.coverUrl}
            wrapperClass="w-full aspect-video rounded border border-[#252a34]"
            sizes="(max-width: 640px) 100vw, 224px"
          />
          <div className="absolute top-2 left-2">
            <CardStatusChips
              game={game}
              libraryStatus={libraryStatus}
              isJpImport={vm.isJpImport}
            />
          </div>
        </div>

        <div className="flex items-center justify-between text-[11px] font-mono tabular-nums px-0.5">
          <span className="inline-flex items-center gap-1.5 text-[#9ba3b0]">
            <span>Rating</span>
            <span
              className={`inline-flex items-center px-1.5 py-0.5 rounded border font-bold leading-none ${vm.ratingStyle.badgeClass}`}
            >
              {vm.ratingDisplay}
            </span>
          </span>
          <span
            className={
              vm.isSale ? "text-[#3fb978] font-medium" : "text-[#9ba3b0]"
            }
          >
            {vm.priceLabel}
          </span>
        </div>
      </div>

      <div className="flex-1 min-w-0 flex flex-col justify-between gap-2.5">
        <div className="space-y-1.5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-[15px] font-semibold text-[#edeff2] group-hover:text-white truncate">
                {game.title}
              </h3>
              <p className="text-[11px] text-[#68707d] truncate mt-0.5">
                {game.publisherName || "Unknown"} | {vm.yearLabel} |{" "}
                {vm.playtimeLabel} | English:{" "}
                {game.supportsEnglish ? "Yes" : "No"}
              </p>
            </div>
            <div className="shrink-0">
              <CardActionButtons
                game={game}
                alwaysVisible={true}
                onLibraryAction={onLibraryAction}
              />
            </div>
          </div>

          {vm.detailedDesc && (
            <p className="text-xs text-[#9ba3b0] leading-relaxed line-clamp-3">
              {vm.detailedDesc}
            </p>
          )}

          {vm.detailedTags.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {vm.detailedTags.map((tag) => (
                <span
                  key={tag}
                  className="px-2 py-0.5 text-[10.5px] rounded bg-[#1c2028] border border-[#252a34] text-[#9ba3b0]"
                >
                  {tag.replace(/-/g, " ")}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="pt-2 border-t border-[#252a34]/80 flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
          <span className="text-[#9ba3b0] line-clamp-1">{vm.signalText}</span>
          {vm.caveatText && (
            <span className="text-[#d99b38]/90 line-clamp-1">
              {vm.caveatText}
            </span>
          )}
        </div>
      </div>
    </article>
  );
}
