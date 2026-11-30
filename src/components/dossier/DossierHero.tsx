"use client";

import { useState } from "react";
import Image from "next/image";
import { Check, ExternalLink, Heart, X } from "lucide-react";
import { getOptimizedCoverUrl } from "@/lib/coverUrl";
import { formatPriceFromUsd, getEshopCountry } from "@/lib/currency";
import { getDossierDisplayOffers } from "@/lib/pricing";
import { isUnratedGame } from "@/lib/ratingStyle";
import { toSafeHttpUrl } from "@/lib/security/inputSanitizer";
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
    activeClass: "bg-[#c94a43]/20 text-white",
    iconClass: "text-[#c94a43]",
  },
  {
    status: "owned",
    label: "Own It",
    icon: Check,
    activeClass: "bg-[#3fb978]/15 text-[#edeff2]",
    iconClass: "text-[#3fb978]",
  },
  {
    status: "disliked",
    label: "Skip",
    icon: X,
    activeClass: "bg-[#d99b38]/15 text-[#d99b38]",
    iconClass: "",
  },
];

/**
 * Top of the game page. Answers the three questions a visitor arrives with,
 * in order: what is it, is it good, and what does it cost here.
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
  const optimized = getOptimizedCoverUrl(game.coverUrl, 800);
  const coverSrc =
    failedUrl && failedUrl === optimized && game.coverUrl !== optimized
      ? game.coverUrl
      : optimized;

  const selectedCountry = getEshopCountry(countryCode);
  const { cheapestOffer, pricedOfferCount, allDelisted } =
    getDossierDisplayOffers(game);
  const cheapestUrl = toSafeHttpUrl(cheapestOffer?.eshopUrl ?? null);
  const showDiscount =
    cheapestOffer !== null && cheapestOffer.discountPct > 0 && !game.isDiscountSpam;

  const releaseYear = game.switchReleaseYear ?? game.firstReleaseYear;
  const tierLabel = formatTierLabel(game.productionTier);
  const metaParts = [
    game.publisherName,
    releaseYear ? String(releaseYear) : null,
    tierLabel !== "Standard" ? tierLabel : null,
  ].filter(Boolean);
  // Only mention the origin when it tells the visitor something (a port or reissue).
  const originLabel =
    game.releaseOrigin === "modern_port_or_remaster" ||
    game.releaseOrigin === "retro_reissue"
      ? formatOriginLabel(game.releaseOrigin)
      : null;

  const formatBadges = [
    game.hasPhysical && { label: "Physical", className: "text-[#9ba3b0]" },
    game.hasDemo && { label: "Free demo", className: "text-[#3fb978]" },
    game.hasSwitch2Upgrade && {
      label: "Switch 2 upgrade",
      className: "text-[#edeff2]",
    },
    game.isCloudVersion && { label: "Cloud only", className: "text-[#d99b38]" },
  ].filter(Boolean) as Array<{ label: string; className: string }>;

  const isUnrated = isUnratedGame(game);
  const reviewLine = isUnrated
    ? "No reviews yet"
    : [
        game.criticScore != null ? `Critics ${game.criticScore}` : null,
        game.userScore != null ? `Players ${Math.round(game.userScore)}` : null,
      ]
        .filter(Boolean)
        .join(" · ") || "Weighted rating";

  return (
    <section className="grid grid-cols-1 md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] gap-6 md:gap-10 items-start">
      <div className="relative w-full aspect-video rounded-lg bg-[#0b0d11] overflow-hidden">
        {coverSrc && failedUrl !== coverSrc ? (
          <Image
            src={coverSrc}
            alt={game.title}
            fill
            unoptimized
            loading="eager"
            decoding="async"
            sizes="(max-width: 768px) 100vw, 480px"
            onError={() => setFailedUrl(coverSrc)}
            className="object-cover"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-xs text-[#68707d] font-mono">
            No Art
          </div>
        )}
      </div>

      <div className="min-w-0 space-y-6">
        <div className="space-y-2">
          <h1 className="text-2xl sm:text-3xl font-semibold text-[#edeff2] leading-tight">
            {game.title}
          </h1>
          <p className="text-sm text-[#9ba3b0]">
            {metaParts.join(" · ")}
            {originLabel && (
              <span className="text-[#68707d]"> · {originLabel}</span>
            )}
          </p>
          {formatBadges.length > 0 && (
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] font-mono">
              {formatBadges.map((b) => (
                <span key={b.label} className={b.className}>
                  {b.label}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-start gap-x-10 gap-y-5">
          <div className="flex items-center gap-3">
            <span
              title={ratingTooltip}
              className={`inline-flex items-center justify-center min-w-12 h-12 px-2.5 rounded border font-mono tabular-nums text-lg font-bold leading-none ${ratingStyle.badgeClass}`}
            >
              {ratingDisplay}
            </span>
            <div className="text-xs leading-snug">
              <div className="text-[#edeff2]">Rating</div>
              <div className="text-[#68707d] font-mono">{reviewLine}</div>
            </div>
          </div>

          <div className="text-xs leading-snug">
            {cheapestOffer && cheapestOffer.priceUsdEquiv != null ? (
              <>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-semibold tabular-nums text-[#edeff2]">
                    {formatPriceFromUsd(
                      cheapestOffer.priceUsdEquiv,
                      selectedCountry.countryCode,
                      fxRates
                    )}
                  </span>
                  {showDiscount && (
                    <span className="px-1.5 py-0.5 rounded bg-[#3fb978]/15 text-[#3fb978] font-mono text-[11px]">
                      -{cheapestOffer.discountPct}%
                    </span>
                  )}
                </div>
                <div className="text-[#68707d] font-mono">
                  {isLoadingLivePrices
                    ? "Checking live prices…"
                    : pricedOfferCount > 1
                      ? `${cheapestOffer.region} eShop · cheapest of ${pricedOfferCount} regions`
                      : `${cheapestOffer.region} eShop`}
                </div>
              </>
            ) : (
              <div className="text-[#9ba3b0]">
                {allDelisted ? "Not currently sold on eShop" : "No eShop price recorded"}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {cheapestUrl && (
            <a
              href={cheapestUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-[#c94a43] hover:bg-[#d6574f] text-xs font-semibold text-white transition-colors"
            >
              View on eShop <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
          {LIBRARY_ACTIONS.map(({ status, label, icon: Icon, activeClass, iconClass }) => {
            const isActive = libraryStatus === status;
            return (
              <button
                key={status}
                type="button"
                aria-pressed={isActive}
                onClick={() => onLibraryAction(game, status)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded text-xs font-medium transition-colors ${
                  isActive
                    ? activeClass
                    : "bg-[#15181e] hover:bg-[#1c2028] text-[#c5ccd6]"
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${iconClass}`} /> {label}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
