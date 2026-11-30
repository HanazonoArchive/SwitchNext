"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { animate, createScope } from "animejs";
import { X } from "lucide-react";
import { DEFAULT_COUNTRY_CODE, DEFAULT_USD_FX_RATES } from "@/lib/currency";
import { formatJpListingCaveat } from "@/lib/jpImport";
import {
  getRatingStyle,
  isUnratedGame,
  UNRATED_VISUAL_STYLE,
} from "@/lib/ratingStyle";
import { sanitizeEnglishTags } from "@/lib/tags";
import type { LiveOfferUpdate } from "@/app/api/prices/route";
import type {
  DlcItem,
  EshopOffer,
  GameRecord,
  LibraryStatus,
  ScoreBreakdown,
} from "@/lib/types";
import { DossierDetailsAndMeters } from "./dossier/DossierDetailsAndMeters";
import { DossierHero } from "./dossier/DossierHero";
import { DossierOffersAndDlc } from "./dossier/DossierOffersAndDlc";
import { DossierSummaryAndTags } from "./dossier/DossierSummaryAndTags";
import {
  formatPerfLabel,
  formatSingleParagraph,
  formatTag,
  HAS_JAPANESE_REGEX,
} from "./dossier/dossierFormatters";
import { OverlayScrollArea } from "./OverlayScroll";

interface DecisionDossierProps {
  game: GameRecord | null;
  scores: ScoreBreakdown | null;
  curatedNote?: {
    pulledBy: string;
    fitSummary: string;
    caveat: string;
  } | null;
  countryCode?: string;
  fxRates?: Record<string, number>;
  onClose: () => void;
  onLibraryAction: (game: GameRecord, status: LibraryStatus) => void;
}

export function DecisionDossier({
  game,
  scores,
  curatedNote,
  countryCode = DEFAULT_COUNTRY_CODE,
  fxRates = DEFAULT_USD_FX_RATES,
  onClose,
  onLibraryAction,
}: DecisionDossierProps) {
  const [translatedMap, setTranslatedMap] = useState<Record<number, string>>({});
  const [translatedVerdictMap, setTranslatedVerdictMap] = useState<
    Record<number, string>
  >({});
  const [verdictFailedMap, setVerdictFailedMap] = useState<
    Record<number, boolean>
  >({});
  const [showOriginalMap, setShowOriginalMap] = useState<
    Record<number, boolean>
  >({});
  const [translatingGameId, setTranslatingGameId] = useState<number | null>(
    null
  );
  const [translateErrorGameId, setTranslateErrorGameId] = useState<
    number | null
  >(null);
  const [dlcCacheByGameId, setDlcCacheByGameId] = useState<
    Record<number, DlcItem[]>
  >({});
  const [liveOffersByGameId, setLiveOffersByGameId] = useState<
    Record<number, EshopOffer[]>
  >({});

  const rootRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const closingRef = useRef(false);

  const rawVerdictSource = game
    ? curatedNote?.fitSummary || game.oneLineHook || game.summary
    : null;

  useEffect(() => {
    if (
      !game ||
      !rawVerdictSource ||
      !HAS_JAPANESE_REGEX.test(rawVerdictSource)
    ) {
      return;
    }
    if (translatedVerdictMap[game.id] || verdictFailedMap[game.id]) return;

    let cancelled = false;
    const controller = new AbortController();

    fetch("/api/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: rawVerdictSource }),
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error("Verdict translation unavailable");
        return (await res.json()) as { translated?: string };
      })
      .then((data) => {
        if (cancelled || !data.translated) return;
        setTranslatedVerdictMap((prev) => ({
          ...prev,
          [game.id]: data.translated!,
        }));
      })
      .catch(() => {
        if (cancelled) return;
        setVerdictFailedMap((prev) => ({ ...prev, [game.id]: true }));
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [game, rawVerdictSource, translatedVerdictMap, verdictFailedMap]);

  const handleToggleTranslate = useCallback(
    async (gameId: number, sourceText: string) => {
      if (translatedMap[gameId]) {
        setShowOriginalMap((prev) => ({ ...prev, [gameId]: !prev[gameId] }));
        return;
      }

      setTranslatingGameId(gameId);
      setTranslateErrorGameId(null);
      try {
        const res = await fetch("/api/translate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: sourceText }),
        });
        const data = (await res.json()) as {
          translated?: string;
          error?: string;
        };
        if (!res.ok || !data.translated) {
          throw new Error(data.error || "Translation failed");
        }
        setTranslatedMap((prev) => ({ ...prev, [gameId]: data.translated! }));
        setShowOriginalMap((prev) => ({ ...prev, [gameId]: false }));
      } catch {
        setTranslateErrorGameId(gameId);
      } finally {
        setTranslatingGameId((curr) => (curr === gameId ? null : curr));
      }
    },
    [translatedMap]
  );

  useEffect(() => {
    if (!game || dlcCacheByGameId[game.id] !== undefined) return;
    let cancelled = false;
    const controller = new AbortController();
    const euOfferUrl =
      game.offers.find((o) => o.region === "EU")?.eshopUrl ?? null;
    const jpHint =
      !game.regionsAvailable.includes("US") &&
      game.regionsAvailable.includes("JP");

    const params = new URLSearchParams({
      gameId: String(game.id),
      title: game.title,
    });
    if (euOfferUrl) params.set("euUrl", euOfferUrl);
    if (jpHint) params.set("jp", "1");

    fetch(`/api/dlc?${params.toString()}`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : { dlcs: [] }))
      .then((data: { dlcs?: DlcItem[] }) => {
        if (cancelled) return;
        setDlcCacheByGameId((prev) => ({
          ...prev,
          [game.id]: Array.isArray(data.dlcs) ? data.dlcs : [],
        }));
      })
      .catch(() => {
        if (cancelled) return;
        setDlcCacheByGameId((prev) => ({ ...prev, [game.id]: [] }));
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [game, dlcCacheByGameId]);

  useEffect(() => {
    if (!game || liveOffersByGameId[game.id] !== undefined) return;
    const isNsuid = (v: string | null | undefined) =>
      Boolean(v && /^\d{10,20}$/.test(v));
    const usNsuid = game.offers.find((o) => o.region === "US" && isNsuid(o.nsuid))?.nsuid;
    const euNsuid = game.offers.find((o) => o.region === "EU" && isNsuid(o.nsuid))?.nsuid;
    const jpNsuid = game.offers.find((o) => o.region === "JP" && isNsuid(o.nsuid))?.nsuid;
    if (!usNsuid && !euNsuid && !jpNsuid) return;

    let cancelled = false;
    const controller = new AbortController();
    const params = new URLSearchParams({ gameId: String(game.id) });
    if (usNsuid) params.set("usNsuid", usNsuid);
    if (euNsuid) params.set("euNsuid", euNsuid);
    if (jpNsuid) params.set("jpNsuid", jpNsuid);

    fetch(`/api/prices?${params.toString()}`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : { offers: [] }))
      .then((data: { offers?: LiveOfferUpdate[] }) => {
        if (cancelled) return;
        const updates = Array.isArray(data.offers) ? data.offers : [];
        const merged = game.offers.map((orig) => {
          const hit = updates.find((u) => u.region === orig.region);
          if (!hit) return orig;
          return {
            ...orig,
            salesStatus: hit.salesStatus,
            currency: hit.currency,
            regularPrice: hit.regularPrice,
            salePrice: hit.salePrice,
            priceUsdEquiv: hit.priceUsdEquiv,
            discountPct: hit.discountPct,
          };
        });
        setLiveOffersByGameId((prev) => ({
          ...prev,
          [game.id]: merged,
        }));
      })
      .catch(() => {
        if (cancelled) return;
        setLiveOffersByGameId((prev) => ({
          ...prev,
          [game.id]: game.offers,
        }));
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [game, liveOffersByGameId]);

  const handleAnimatedClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    const panel = panelRef.current;
    const backdrop = backdropRef.current;
    if (!panel || !backdrop) {
      closingRef.current = false;
      onClose();
      return;
    }
    animate(backdrop, { opacity: [1, 0], duration: 160, ease: "out(2)" });
    animate(panel, {
      translateX: [0, 36],
      opacity: [1, 0],
      duration: 180,
      ease: "in(2)",
      onComplete: () => {
        closingRef.current = false;
        onClose();
      },
    });
  }, [onClose]);

  useEffect(() => {
    if (!game) return;
    closingRef.current = false;
    const scope = createScope({
      root: rootRef,
      mediaQueries: { reduceMotion: "(prefers-reduced-motion)" },
    }).add((self) => {
      const reduceMotion = Boolean(self?.matches?.reduceMotion);
      const dur = reduceMotion ? 0 : 240;
      if (backdropRef.current) {
        animate(backdropRef.current, {
          opacity: [0, 1],
          duration: dur * 0.8,
          ease: "out(2)",
        });
      }
      if (panelRef.current) {
        animate(panelRef.current, {
          translateX: [36, 0],
          opacity: [0, 1],
          duration: dur,
          ease: "out(3)",
        });
      }
      const fills =
        rootRef.current?.querySelectorAll<HTMLElement>(".dossier-meter-fill");
      if (fills && fills.length > 0 && !reduceMotion) {
        fills.forEach((fill, idx) => {
          animate(fill, {
            width: ["0%", fill.dataset.meterWidth || "0%"],
            delay: 80 + idx * 45,
            duration: 380,
            ease: "out(3)",
          });
        });
      }
    });
    return () => scope.revert();
  }, [game]);

  if (!game) return null;

  const allTags = sanitizeEnglishTags([
    ...game.genres,
    ...game.themes,
    ...game.mechanicsTags,
    ...game.perspectives,
    ...game.gameModes,
    ...game.keywords,
  ])
    .map(formatTag)
    .slice(0, 16);

  const verdictText = rawVerdictSource;
  const isEditorialVerdict = Boolean(curatedNote?.fitSummary?.trim());
  const hasJapaneseVerdict = Boolean(
    verdictText && HAS_JAPANESE_REGEX.test(verdictText)
  );
  const translatedVerdict = translatedVerdictMap[game.id] ?? null;
  const isTranslatingVerdict =
    hasJapaneseVerdict && !translatedVerdict && !verdictFailedMap[game.id];
  const isVerdictTranslated = Boolean(translatedVerdict);
  const displayedVerdict = translatedVerdict ?? verdictText;

  const descriptionParagraph = formatSingleParagraph(
    game.summary || game.oneLineHook || curatedNote?.fitSummary
  );
  const hasJapaneseDescription = Boolean(
    descriptionParagraph && HAS_JAPANESE_REGEX.test(descriptionParagraph)
  );
  const translatedDescription = translatedMap[game.id] ?? null;
  const showingTranslation = Boolean(
    translatedDescription && !showOriginalMap[game.id]
  );
  const displayedDescription = showingTranslation
    ? translatedDescription
    : descriptionParagraph;

  const dlcs = dlcCacheByGameId[game.id];
  const isLoadingDlc = dlcs === undefined;
  const hasVerifiableNsuid = game.offers.some((o) =>
    Boolean(o.nsuid && /^\d{10,20}$/.test(o.nsuid))
  );
  const resolvedOffers = liveOffersByGameId[game.id] ?? game.offers;
  const isLoadingLivePrices =
    hasVerifiableNsuid && liveOffersByGameId[game.id] === undefined;
  const gameWithResolvedOffers =
    resolvedOffers === game.offers ? game : { ...game, offers: resolvedOffers };

  const matchedText =
    curatedNote?.pulledBy ||
    (scores?.matchedPulledBy.length
      ? scores.matchedPulledBy.join(" | ")
      : scores?.matchedTags.length
        ? scores.matchedTags.map(formatTag).join(", ")
        : null);

  const perfText = formatPerfLabel(game.switchPerfTier);
  const isUnrated = isUnratedGame(game);
  const numericRating = Math.round(game.effectiveQualityScore);
  const ratingDisplay = isUnrated ? "—" : String(numericRating);
  const ratingTooltip = isUnrated
    ? "Not enough reviews yet"
    : "Weighted critic and player rating out of 100";
  const ratingStyle = isUnrated
    ? UNRATED_VISUAL_STYLE
    : getRatingStyle(numericRating);
  const rawCaveat = curatedNote?.caveat?.trim() || game.postLaunchNote || null;
  const jpCaveat = formatJpListingCaveat(game);
  const distinctCaveat =
    rawCaveat &&
    rawCaveat.toLowerCase() !== perfText.toLowerCase() &&
    !rawCaveat.toLowerCase().includes("30fps") &&
    !rawCaveat.toLowerCase().includes("no switch 2 upgrade") &&
    !rawCaveat.toLowerCase().includes("minimal caveats")
      ? rawCaveat
      : game.isCloudVersion
        ? "Requires constant high-speed internet"
        : jpCaveat ?? (game.postLaunchNote || null);

  return (
    <div ref={rootRef} className="fixed inset-0 z-50 flex justify-end">
      <div
        ref={backdropRef}
        onClick={handleAnimatedClose}
        className="fixed inset-0 bg-black/65"
      />
      <aside
        ref={panelRef}
        onClick={(e) => e.stopPropagation()}
        className="relative z-10 w-full max-w-lg h-full bg-[#15181e] border-l border-[#252a34] flex flex-col"
      >
        <div className="shrink-0 z-10 flex items-center justify-between gap-3 px-5 py-3.5 bg-[#15181e]/95 border-b border-[#252a34] backdrop-blur-sm">
          <div className="flex items-center gap-3 min-w-0">
            <span
              title={ratingTooltip}
              className={`shrink-0 inline-flex items-center justify-center min-w-10 h-10 px-2 rounded border font-mono tabular-nums text-base font-bold leading-none ${ratingStyle.badgeClass}`}
            >
              {ratingDisplay}
            </span>
            <div className="min-w-0">
              <span className="block text-[11px] font-mono uppercase tracking-wider text-[#68707d]">
                Game Title
              </span>
              <h2 className="text-base font-semibold text-[#edeff2] line-clamp-1">
                {game.title}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={handleAnimatedClose}
            className="shrink-0 p-1.5 rounded hover:bg-[#1c2028] text-[#9ba3b0] hover:text-[#edeff2] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <OverlayScrollArea className="flex-1" scrollClassName="p-5 space-y-6">
          <DossierHero
            game={game}
            onLibraryAction={onLibraryAction}
            onAfterAction={handleAnimatedClose}
          />

          <DossierSummaryAndTags
            game={game}
            descriptionParagraph={descriptionParagraph}
            hasJapaneseDescription={hasJapaneseDescription}
            displayedDescription={displayedDescription}
            showingTranslation={showingTranslation}
            isTranslatingDescription={translatingGameId === game.id}
            hasTranslateError={translateErrorGameId === game.id}
            onToggleTranslate={() =>
              descriptionParagraph &&
              handleToggleTranslate(game.id, descriptionParagraph)
            }
            allTags={allTags}
            verdictText={verdictText}
            isEditorialVerdict={isEditorialVerdict}
            isVerdictTranslated={isVerdictTranslated}
            isTranslatingVerdict={isTranslatingVerdict}
            displayedVerdict={displayedVerdict}
            matchedText={matchedText}
            perfText={perfText}
            distinctCaveat={distinctCaveat}
          />

          <DossierDetailsAndMeters game={game} scores={scores} />

          <DossierOffersAndDlc
            game={gameWithResolvedOffers}
            dlcs={dlcs}
            isLoadingDlc={isLoadingDlc}
            isLoadingLivePrices={isLoadingLivePrices}
            countryCode={countryCode}
            fxRates={fxRates}
          />
        </OverlayScrollArea>
      </aside>
    </div>
  );
}
