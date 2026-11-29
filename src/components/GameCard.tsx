"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { Check, Heart, X } from "lucide-react";
import { getOptimizedCoverUrl } from "@/lib/coverUrl";
import {
  DEFAULT_COUNTRY_CODE,
  DEFAULT_USD_FX_RATES,
  formatPriceFromUsd,
} from "@/lib/currency";
import { getRatingStyle } from "@/lib/ratingStyle";
import type {
  GameRecord,
  LibraryStatus,
  ScoreBreakdown,
  ViewMode,
} from "@/lib/types";

interface GameCardProps {
  game: GameRecord;
  scores: ScoreBreakdown;
  pulledBy?: string;
  fitSummary?: string;
  caveat?: string;
  libraryStatus?: LibraryStatus;
  viewMode?: ViewMode;
  countryCode?: string;
  fxRates?: Record<string, number>;
  onSelect: (game: GameRecord) => void;
  onLibraryAction: (game: GameRecord, status: LibraryStatus) => void;
}

function formatPriceBadge(
  game: GameRecord,
  countryCode: string,
  fxRates: Record<string, number>
): {
  label: string;
  isSale: boolean;
} {
  if (game.isDelisted) {
    return { label: "Cartridge Only", isSale: false };
  }
  const effective = game.lowestSaleUsdEquiv ?? game.lowestPriceUsdEquiv;
  if (effective == null) return { label: "Price N/A", isSale: false };
  if (effective === 0) return { label: "Free / Upgrade", isSale: false };

  const formatted = formatPriceFromUsd(effective, countryCode, fxRates);
  const hasValidSale = !game.isDiscountSpam && game.bestDiscountPct > 0;
  const regTag =
    !game.regionsAvailable.includes("US") && game.regionsAvailable.includes("JP")
      ? " JP"
      : "";
  if (hasValidSale) {
    return {
      label: `${formatted} (-${game.bestDiscountPct}%)${regTag}`,
      isSale: true,
    };
  }
  return { label: `${formatted}${regTag}`, isSale: false };
}

function formatDescriptionPreview(raw: string | null | undefined): string | null {
  if (!raw) return null;
  return raw.replace(/\s+/g, " ").trim() || null;
}

function cleanCaveat(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (
    lower.includes("no switch 2 upgrade") ||
    lower.includes("minimal caveats") ||
    lower === "smaller critic sample size"
  ) {
    return null;
  }
  return trimmed;
}

export function GameCard({
  game,
  scores,
  pulledBy,
  fitSummary,
  caveat,
  libraryStatus,
  viewMode = "tile",
  countryCode = DEFAULT_COUNTRY_CODE,
  fxRates = DEFAULT_USD_FX_RATES,
  onSelect,
  onLibraryAction,
}: GameCardProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [inView, setInView] = useState(false);
  const thumbRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = thumbRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      queueMicrotask(() => setInView(true));
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: "320px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const price = formatPriceBadge(game, countryCode, fxRates);
  const optimizedCoverUrl = getOptimizedCoverUrl(game.coverUrl, 560);
  const activeCoverUrl =
    failedSrc && failedSrc === optimizedCoverUrl && game.coverUrl !== optimizedCoverUrl
      ? game.coverUrl
      : optimizedCoverUrl;
  const showCover = Boolean(activeCoverUrl) && failedSrc !== activeCoverUrl;
  const isImageLoaded = Boolean(activeCoverUrl) && loadedSrc === activeCoverUrl;
  const ratingDisplay = Math.round(game.effectiveQualityScore);
  const ratingStyle = getRatingStyle(ratingDisplay);
  const playtimeLabel =
    game.hltbMainH && game.hltbMainH > 0
      ? `${Number.isInteger(game.hltbMainH) ? game.hltbMainH : game.hltbMainH.toFixed(1)}h`
      : "N/A";
  const isJpImport =
    !game.regionsAvailable.includes("US") &&
    !game.regionsAvailable.includes("EU") &&
    game.regionsAvailable.includes("JP");

  const editorialPitch =
    formatDescriptionPreview(game.oneLineHook) ||
    formatDescriptionPreview(game.summary) ||
    `${ratingDisplay >= 82 ? "Acclaimed" : "Notable"} ${
      game.genres.slice(0, 2).join(" & ") || "Switch"
    } experience.`;

  const validPulledBy =
    pulledBy && !pulledBy.startsWith("Fits ") && !pulledBy.startsWith("Top ")
      ? pulledBy
      : null;

  const defaultSignal =
    scores.matchedPulledBy.length > 0 && scores.tasteMatch >= 55
      ? `Picked for your ${scores.matchedPulledBy[0]} taste — ${editorialPitch}`
      : validPulledBy && !fitSummary
        ? `${validPulledBy} — ${editorialPitch}`
        : editorialPitch;

  const defaultCaveat =
    cleanCaveat(caveat) ??
    (game.isCloudVersion
      ? "Cloud streaming required"
      : isJpImport
        ? game.supportsEnglish
          ? "JP eShop exclusive | English supported"
          : "JP eShop exclusive | Japanese only"
        : game.postLaunchRedemption
          ? "Post-launch updates lifted player consensus"
          : game.hasDemo
            ? "Free eShop demo available"
            : game.hasSwitch2Upgrade
              ? "Switch 2 Edition / upgrade available"
              : null);

  const yearLabel =
    game.switchReleaseYear &&
    game.firstReleaseYear &&
    game.switchReleaseYear > game.firstReleaseYear
      ? `${game.firstReleaseYear} | Switch ${game.switchReleaseYear}`
      : `${game.switchReleaseYear ?? game.firstReleaseYear ?? "—"}`;

  const statusChips = (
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

  const actionButtons = (alwaysVisible = false) => (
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

  const renderThumb = (wrapperClass: string, sizes: string) => (
    <div
      ref={thumbRef}
      className={`relative bg-[#0b0d11] overflow-hidden shrink-0 ${wrapperClass}`}
    >
      {showCover && activeCoverUrl ? (
        inView && (
          <Image
            src={activeCoverUrl}
            alt={game.title}
            fill
            unoptimized
            loading="lazy"
            decoding="async"
            sizes={sizes}
            onLoad={() => setLoadedSrc(activeCoverUrl)}
            onError={() => setFailedSrc(activeCoverUrl)}
            className={`object-cover group-hover:scale-[1.02] transition-all duration-300 ${
              isImageLoaded ? "opacity-100" : "opacity-0"
            }`}
          />
        )
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center px-3 text-center bg-[#12151b]">
          <span className="text-[10px] font-mono uppercase tracking-wider text-[#68707d] truncate max-w-full">
            {game.publisherName || "Switch Title"}
          </span>
          <span className="mt-0.5 text-xs text-[#9ba3b0] line-clamp-2">
            {game.title}
          </span>
        </div>
      )}
    </div>
  );

  if (viewMode === "list") {
    return (
      <article
        onClick={() => onSelect(game)}
        className="game-card-anim group w-full flex items-center gap-3.5 p-2.5 bg-[#15181e] border border-[#252a34] hover:border-[#3c4454] rounded-md cursor-pointer transition-colors"
      >
        {renderThumb(
          "w-32 sm:w-40 aspect-video rounded border border-[#252a34]",
          "160px"
        )}

        <div className="flex-1 min-w-0 space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-sm font-medium text-[#edeff2] group-hover:text-white truncate">
              {game.title}
            </h3>
            {statusChips}
          </div>
          <p className="text-[11px] text-[#68707d] truncate">
            {game.publisherName || "Unknown"} | {yearLabel}
            {game.genres.length > 0
              ? ` | ${game.genres.slice(0, 3).join(" | ")}`
              : ""}
          </p>
          <p className="text-xs text-[#9ba3b0] line-clamp-1">
            {fitSummary || defaultSignal}
          </p>
          {defaultCaveat && (
            <p className="text-[11px] text-[#d99b38]/90 line-clamp-1">
              {defaultCaveat}
            </p>
          )}
        </div>

        <div className="hidden md:flex flex-col items-end gap-1 shrink-0 font-mono tabular-nums text-xs pr-2">
          <div className="flex items-center gap-2 text-[#9ba3b0]">
            <span className="inline-flex items-center gap-1.5">
              <span>Rating</span>
              <span
                className={`inline-flex items-center px-1.5 py-0.5 rounded border font-bold leading-none ${ratingStyle.badgeClass}`}
              >
                {ratingDisplay}
              </span>
            </span>
            <span className="text-[#323947]">|</span>
            <span>{playtimeLabel}</span>
          </div>
          <span
            className={
              price.isSale ? "text-[#3fb978] font-medium" : "text-[#9ba3b0]"
            }
          >
            {price.label}
          </span>
        </div>

        <div className="shrink-0">{actionButtons(true)}</div>
      </article>
    );
  }

  if (viewMode === "detailed") {
    const detailedDesc = formatDescriptionPreview(
      game.summary || fitSummary || defaultSignal
    );
    const detailedTags = Array.from(
      new Set([...game.genres, ...game.mechanicsTags])
    ).slice(0, 6);

    return (
      <article
        onClick={() => onSelect(game)}
        className="game-card-anim group w-full flex flex-col sm:flex-row gap-4 p-3.5 bg-[#15181e] border border-[#252a34] hover:border-[#3c4454] rounded-md cursor-pointer transition-colors"
      >
        <div className="sm:w-56 shrink-0 space-y-2">
          <div className="relative">
            {renderThumb(
              "w-full aspect-video rounded border border-[#252a34]",
              "(max-width: 640px) 100vw, 224px"
            )}
            <div className="absolute top-2 left-2">{statusChips}</div>
          </div>

          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums px-0.5">
            <span className="inline-flex items-center gap-1.5 text-[#9ba3b0]">
              <span>Rating</span>
              <span
                className={`inline-flex items-center px-1.5 py-0.5 rounded border font-bold leading-none ${ratingStyle.badgeClass}`}
              >
                {ratingDisplay}
              </span>
            </span>
            <span
              className={
                price.isSale ? "text-[#3fb978] font-medium" : "text-[#9ba3b0]"
              }
            >
              {price.label}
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
                  {game.publisherName || "Unknown"} | {yearLabel} |{" "}
                  {playtimeLabel} | English:{" "}
                  {game.supportsEnglish ? "Yes" : "No"}
                </p>
              </div>
              <div className="shrink-0">{actionButtons(true)}</div>
            </div>

            {detailedDesc && (
              <p className="text-xs text-[#9ba3b0] leading-relaxed line-clamp-3">
                {detailedDesc}
              </p>
            )}

            {detailedTags.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {detailedTags.map((tag) => (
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
            <span className="text-[#9ba3b0] line-clamp-1">
              {fitSummary || defaultSignal}
            </span>
            {defaultCaveat && (
              <span className="text-[#d99b38]/90 line-clamp-1">
                {defaultCaveat}
              </span>
            )}
          </div>
        </div>
      </article>
    );
  }

  return (
    <article
      onClick={() => onSelect(game)}
      className="game-card-anim group relative w-full h-full flex flex-col bg-[#15181e] border border-[#252a34] hover:border-[#3c4454] rounded-md overflow-hidden cursor-pointer transition-colors"
    >
      {/* Consistent 16:9 Cover Frame */}
      <div className="relative aspect-video w-full bg-[#0b0d11] border-b border-[#252a34] overflow-hidden">
        {renderThumb("w-full h-full", "(max-width: 768px) 100vw, 25vw")}

        {/* Quiet Top-Left Status */}
        <div className="absolute top-2 left-2">{statusChips}</div>

        {/* Inline 1-Click Library Feedback */}
        <div className="absolute bottom-2 right-2">{actionButtons(false)}</div>
      </div>

      {/* Card Body */}
      <div className="flex-1 flex flex-col p-3 gap-2">
        <div>
          <h3 className="text-[14px] font-medium leading-snug text-[#edeff2] line-clamp-1 group-hover:text-white">
            {game.title}
          </h3>
          <p className="text-[11px] text-[#68707d] truncate mt-0.5">
            {game.publisherName || "Unknown"} | {yearLabel}
          </p>
        </div>

        {/* Clear Tabular Fact Strip */}
        <div className="flex items-center justify-between gap-3 text-[11.5px] font-mono tabular-nums pt-1.5 border-t border-[#252a34]">
          <div className="flex items-center gap-1.5 text-[#9ba3b0] min-w-0 truncate">
            <span
              className="inline-flex items-center gap-1.5 shrink-0"
              title="Weighted critic and player rating out of 100"
            >
              <span>Rating</span>
              <span
                className={`inline-flex items-center px-1.5 py-0.5 rounded border font-bold leading-none ${ratingStyle.badgeClass}`}
              >
                {ratingDisplay}
              </span>
            </span>
            <span className="text-[#323947]">|</span>
            <span title="Estimated main story completion time">
              {playtimeLabel}
            </span>
          </div>
          <span
            className={`shrink-0 ${
              price.isSale ? "text-[#3fb978] font-medium" : "text-[#9ba3b0]"
            }`}
          >
            {price.label}
          </span>
        </div>

        {/* Uniform Signal & Fixed-Height Bottom Note Slot */}
        <div className="flex-1 flex flex-col pt-1.5 border-t border-[#252a34]/70 gap-1.5 text-[11.5px] leading-snug">
          <p className="text-[#9ba3b0] line-clamp-2 min-h-[2.45em]">
            {fitSummary || defaultSignal}
          </p>
          <p
            className={`mt-auto line-clamp-1 min-h-[1.15em] ${
              defaultCaveat ? "text-[#d99b38]/90" : "text-transparent select-none"
            }`}
            aria-hidden={!defaultCaveat}
          >
            {defaultCaveat || "—"}
          </p>
        </div>
      </div>
    </article>
  );
}
