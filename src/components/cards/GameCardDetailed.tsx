"use client";

import { Clock } from "lucide-react";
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
  const formatSummary = game.isCloudVersion
    ? "Cloud"
    : game.physicalOnly
      ? "Cartridge"
      : game.hasPhysical
        ? "Phys/Dig"
        : game.isDelisted
          ? "Delisted"
          : "Digital";

  return (
    <article
      onClick={() => onSelect(game)}
      className="game-card-anim group w-full flex flex-col sm:flex-row gap-4 p-3.5 bg-[#15181e] border border-[#252a34] hover:border-[#3c4454] rounded-md cursor-pointer transition-colors"
    >
      <div className="sm:w-44 xl:w-48 shrink-0 flex flex-col gap-2">
        <div className="relative">
          <LazyCoverImage
            title={game.title}
            publisherName={game.publisherName}
            coverUrl={game.coverUrl}
            wrapperClass="w-full aspect-video rounded border border-[#252a34] bg-[#0b0d11]"
            sizes="(max-width: 640px) 100vw, 192px"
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
        </div>

        <div className="bg-[#0e1014] border border-[#252a34] rounded px-2.5 py-2 space-y-1.5 font-mono tabular-nums">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span
              className={`truncate ${
                vm.isSale ? "text-[#3fb978] font-semibold" : "text-[#edeff2]"
              }`}
            >
              {vm.priceLabel}
            </span>
            <span
              title="Weighted quality score out of 100"
              className={`inline-flex items-center px-1.5 py-0.5 rounded border text-xs font-bold leading-none shrink-0 ${vm.ratingStyle.badgeClass}`}
            >
              {vm.ratingDisplay}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] text-[#7c8594] pt-1 border-t border-[#252a34]/70">
            <span
              title="Estimated main story completion time"
              className="inline-flex items-center gap-1 text-[#9ba3b0]"
            >
              <Clock className="w-3 h-3 text-[#68707d]" />
              {vm.playtimeLabel}
            </span>
            <span className="truncate">
              {game.supportsEnglish ? "ENG" : "No ENG"} · {formatSummary}
            </span>
          </div>
        </div>
      </div>

      <div className="flex-1 min-w-0 flex flex-col justify-between gap-2.5">
        <div className="space-y-2">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-[15.5px] font-semibold text-[#edeff2] group-hover:text-white truncate">
                {game.title}
              </h3>
              <p className="text-[11.5px] text-[#7c8594] truncate mt-0.5">
                {game.publisherName || "Unknown"} · {vm.yearLabel}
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
            <div className="flex flex-wrap gap-1.5">
              {vm.detailedTags.slice(0, 5).map((tag) => (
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

        <div className="pt-2 border-t border-[#252a34]/80 flex items-center justify-between gap-2 text-[11px]">
          <span className="min-w-0 truncate">
            {vm.personalizedFitNote ? (
              <span className="text-[#c8cfd9]">{vm.personalizedFitNote}</span>
            ) : vm.caveatText ? (
              <span className="text-[#d99b38]/90">{vm.caveatText}</span>
            ) : (
              <span className="text-[#68707d]">
                Click card for eShop offers & full breakdown
              </span>
            )}
          </span>
          {vm.personalizedFitNote && vm.caveatText ? (
            <span className="text-[#d99b38]/90 shrink-0 truncate max-w-[48%]">
              {vm.caveatText}
            </span>
          ) : (
            <span className="text-[#68707d] group-hover:text-[#c8cfd9] font-mono shrink-0 transition-colors">
              View →
            </span>
          )}
        </div>
      </div>
    </article>
  );
}
