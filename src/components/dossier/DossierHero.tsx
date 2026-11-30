"use client";

import { useState } from "react";
import Image from "next/image";
import { Check, Heart, X } from "lucide-react";
import { getOptimizedCoverUrl } from "@/lib/coverUrl";
import { formatPriceFromUsd, getEshopCountry } from "@/lib/currency";
import { getDossierDisplayOffers } from "@/lib/pricing";
import { isUnratedGame } from "@/lib/ratingStyle";
import type { RatingVisualStyle } from "@/lib/ratingStyle";
import type { GameRecord, LibraryStatus } from "@/lib/types";
import { formatOriginLabel, formatTierLabel } from "./dossierFormatters";

const LIBRARY_ACTIONS: Array<{
  status: LibraryStatus;
  label: string;
  icon: typeof Heart;
  activeClass: string;
  iconClass: string;
}> = [
  {
    status: "loved",
    label: "Loved",
    icon: Heart,
    activeClass: "border-[#c94a43] bg-[#c94a43]/20 text-white",
    iconClass: "text-[#c94a43]",
  },
  {
    status: "owned",
    label: "Own It",
    icon: Check,
    activeClass: "border-[#3fb978] bg-[#3fb978]/15 text-[#edeff2]",
    iconClass: "text-[#3fb978]",
  },
  {
    status: "disliked",
    label: "Skip",
    icon: X,
    activeClass: "border-[#d99b38] bg-[#d99b38]/15 text-[#d99b38]",
    iconClass: "",
  },
];

/**
 * Hero summary band matching SwitchNext's bordered dark-tool aesthetic:
 * large thumbnail beside title, publisher/release/format chips, best price, and library actions.
 */
export function DossierHero({
  game,
  ratingDisplay,
  ratingTooltip,
  ratingStyle,
  countryCode,
  fxRates,
  isLoadingLivePrices = false,
  libraryStatus,
  onLibraryAction,
}: {
  game: GameRecord;
  ratingDisplay: string;
  ratingTooltip: string;
  ratingStyle: RatingVisualStyle;
  countryCode: string;
  fxRates: Record<string, number>;
  isLoadingLivePrices?: boolean;
  libraryStatus?: LibraryStatus;
  onLibraryAction: (game: GameRecord, status: LibraryStatus) => void;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const optimized = getOptimizedCoverUrl(game.coverUrl, 640);
  const coverSrc =
    failedUrl && failedUrl === optimized && game.coverUrl !== optimized
      ? game.coverUrl
      : optimized;

  const selectedCountry = getEshopCountry(countryCode);
  const { cheapestOffer, allDelisted } = getDossierDisplayOffers(game);

  const releaseYear = game.switchReleaseYear ?? game.firstReleaseYear;
  const tierLabel = formatTierLabel(game.productionTier);
  const typeSummary =
    [
      tierLabel !== "Standard" ? tierLabel : null,
      formatOriginLabel(game.releaseOrigin),
    ]
      .filter(Boolean)
      .join(" | ") || tierLabel;

  const formatBadges = [
    game.hasPhysical && { label: "Physical", className: "text-[#9ba3b0]" },
    game.hasDemo && { label: "Free Demo", className: "text-[#3fb978]" },
    game.hasSwitch2Upgrade && {
      label: "Switch 2 Upgrade",
      className: "text-[#edeff2]",
    },
    game.isCloudVersion && { label: "Cloud Only", className: "text-[#d99b38]" },
  ].filter(Boolean) as Array<{ label: string; className: string }>;

  const isUnrated = isUnratedGame(game);
  const scoreSummary = isUnrated
    ? "Not enough reviews yet"
    : [
        game.criticScore != null ? `Critics ${game.criticScore}` : null,
        game.userScore != null ? `Players ${Math.round(game.userScore)}` : null,
      ]
        .filter(Boolean)
        .join(" | ") || "Weighted rating";

  return (
    <section className="rounded-md border border-[#252a34] bg-[#15181e] p-4 sm:p-5">
      <div className="flex flex-col md:flex-row gap-5 md:items-stretch">
        <div className="relative w-full md:w-[340px] lg:w-[400px] aspect-video shrink-0 rounded border border-[#252a34] bg-[#0b0d11] overflow-hidden">
          {coverSrc && failedUrl !== coverSrc ? (
            <Image
              src={coverSrc}
              alt={game.title}
              fill
              unoptimized
              loading="eager"
              decoding="async"
              sizes="(max-width: 768px) 100vw, 400px"
              onError={() => setFailedUrl(coverSrc)}
              className="object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-xs text-[#68707d] font-mono">
              No Art
            </div>
          )}
        </div>

        <div className="flex-1 min-w-0 flex flex-col justify-between gap-3">
          <div className="space-y-3">
            <div className="flex items-center gap-3 min-w-0">
              <span
                title={`${ratingTooltip} (${scoreSummary})`}
                className={`shrink-0 inline-flex items-center justify-center min-w-10 h-10 px-2 rounded border font-mono tabular-nums text-base font-bold leading-none ${ratingStyle.badgeClass}`}
              >
                {ratingDisplay}
              </span>
              <div className="min-w-0">
                <span className="block text-[11px] font-mono uppercase tracking-wider text-[#68707d]">
                  Game Title
                </span>
                <h1 className="text-lg sm:text-xl font-semibold text-[#edeff2] leading-tight">
                  {game.title}
                </h1>
              </div>
            </div>

            <dl className="grid grid-cols-[72px_1fr] gap-x-3 gap-y-1 text-xs">
              <dt className="text-[#68707d]">Publisher</dt>
              <dd className="text-[#edeff2] truncate">
                {game.publisherName || "Unknown"}
              </dd>
              <dt className="text-[#68707d]">Year</dt>
              <dd className="font-mono tabular-nums text-[#edeff2]">
                {releaseYear ?? "TBA"}
              </dd>
              <dt className="text-[#68707d]">Type</dt>
              <dd className="text-[#9ba3b0]">{typeSummary}</dd>
            </dl>

            {formatBadges.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {formatBadges.map((b) => (
                  <span
                    key={b.label}
                    className={`px-2 py-0.5 text-[10.5px] font-mono border border-[#252a34] bg-[#0e1014] rounded ${b.className}`}
                  >
                    {b.label}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-3">
            {cheapestOffer && cheapestOffer.priceUsdEquiv != null ? (
              <div className="text-base font-mono font-semibold tabular-nums text-[#edeff2]">
                {formatPriceFromUsd(
                  cheapestOffer.priceUsdEquiv,
                  selectedCountry.countryCode,
                  fxRates
                )}
              </div>
            ) : (
              <div className="text-xs font-mono text-[#68707d]">
                {isLoadingLivePrices
                  ? "Checking price..."
                  : allDelisted
                    ? "Delisted on eShop"
                    : "No eShop price recorded"}
              </div>
            )}

            <div className="grid grid-cols-3 gap-2">
              {LIBRARY_ACTIONS.map(
                ({ status, label, icon: Icon, activeClass, iconClass }) => {
                  const isActive = libraryStatus === status;
                  return (
                    <button
                      key={status}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => onLibraryAction(game, status)}
                      className={`inline-flex w-full items-center justify-center gap-1.5 px-3 py-2 rounded border text-xs font-medium transition-colors ${
                        isActive
                          ? activeClass
                          : "border-[#252a34] bg-[#0e1014] hover:border-[#3c4454] text-[#edeff2]"
                      }`}
                    >
                      <Icon className={`w-3.5 h-3.5 shrink-0 ${iconClass}`} />{" "}
                      <span className="truncate">{label}</span>
                    </button>
                  );
                }
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
