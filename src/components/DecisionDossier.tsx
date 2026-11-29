"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { animate, createScope } from "animejs";
import { Check, ExternalLink, Heart, Languages, ShieldAlert, X } from "lucide-react";
import { getOptimizedCoverUrl } from "@/lib/coverUrl";
import {
  DEFAULT_COUNTRY_CODE,
  DEFAULT_USD_FX_RATES,
  formatPriceFromUsd,
  getEshopCountry,
} from "@/lib/currency";
import { getRatingStyle } from "@/lib/ratingStyle";
import { sanitizeEnglishTags } from "@/lib/tags";
import type { DlcItem, GameRecord, LibraryStatus, ScoreBreakdown } from "@/lib/types";
import { OverlayScrollArea } from "./OverlayScroll";

const HAS_JAPANESE_REGEX = /[\u3040-\u30ff\u4e00-\u9faf]/;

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

function MeterRow({
  label,
  value,
  hint,
}: {
  label: string;
  value: number;
  hint: string;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  const ratingStyle = getRatingStyle(clamped);
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[12px]">
        <span className="text-[#9ba3b0]">{label}</span>
        <span className="font-mono tabular-nums">
          <span className={`font-semibold ${ratingStyle.textClass}`}>
            {clamped}
          </span>
          <span className="text-[#68707d]">/100</span>
        </span>
      </div>
      <div className="h-1.5 w-full bg-[#0e1014] rounded-sm overflow-hidden border border-[#252a34]">
        <div
          data-meter-width={`${clamped}%`}
          className={`dossier-meter-fill h-full ${ratingStyle.barClass}`}
          style={{ width: `${clamped}%` }}
        />
      </div>
      <p className="text-[11px] text-[#68707d]">{hint}</p>
    </div>
  );
}

function formatPerfLabel(tier: GameRecord["switchPerfTier"]): string {
  switch (tier) {
    case "solid_60":
      return "Native 60 fps";
    case "stable_30":
      return "Locked 30 fps (Switch 1)";
    case "compromised":
      return "Variable frame rate on Switch 1";
    case "cloud":
      return "Cloud streaming only";
    default:
      return "Standard Switch release";
  }
}

function formatTierLabel(tier: GameRecord["productionTier"]): string {
  switch (tier) {
    case "aaa":
      return "AAA";
    case "aa":
      return "AA";
    case "indie_craft":
      return "Indie";
    case "retro_reissue":
      return "Retro";
    case "suspected_slop":
      return "Unverified";
    default:
      return "Standard";
  }
}

function formatOriginLabel(origin: GameRecord["releaseOrigin"]): string {
  switch (origin) {
    case "modern_original":
      return "Modern Original";
    case "modern_port_or_remaster":
      return "Port / Remaster";
    case "retro_reissue":
      return "Classic Reissue";
    default:
      return "Switch Release";
  }
}

function formatHiddenGemHint(score: number): string {
  if (score >= 70) {
    return "High review quality despite low mainstream buzz — true hidden gem";
  }
  if (score >= 45) {
    return "Strong critical standing with moderate mainstream awareness";
  }
  return "Already widely known relative to its review scores";
}

function formatSingleParagraph(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(/\s+/g, " ").trim();
  if (!cleaned) return null;
  if (cleaned.length <= 420) return cleaned;
  const slice = cleaned.slice(0, 420);
  const lastPeriod = Math.max(slice.lastIndexOf(". "), slice.lastIndexOf("! "), slice.lastIndexOf("? "));
  if (lastPeriod >= 180) {
    return slice.slice(0, lastPeriod + 1).trim();
  }
  return `${slice.trim()}...`;
}

function formatConsoleLabel(consoleType: GameRecord["targetConsole"]): string {
  switch (consoleType) {
    case "switch2":
      return "Switch 2 Exclusive";
    case "both":
      return "Switch 1 | Switch 2";
    default:
      return "Nintendo Switch";
  }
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
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [translatedMap, setTranslatedMap] = useState<Record<number, string>>({});
  const [translatedVerdictMap, setTranslatedVerdictMap] = useState<Record<number, string>>({});
  const [verdictFailedMap, setVerdictFailedMap] = useState<Record<number, boolean>>({});
  const [showOriginalMap, setShowOriginalMap] = useState<Record<number, boolean>>({});
  const [translatingGameId, setTranslatingGameId] = useState<number | null>(null);
  const [translateErrorGameId, setTranslateErrorGameId] = useState<number | null>(null);
  const [dlcCacheByGameId, setDlcCacheByGameId] = useState<Record<number, DlcItem[]>>({});
  const rootRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const closingRef = useRef(false);

  const rawVerdictSource = game
    ? curatedNote?.fitSummary || game.oneLineHook || game.summary
    : null;

  useEffect(() => {
    if (!game || !rawVerdictSource || !HAS_JAPANESE_REGEX.test(rawVerdictSource)) {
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
        const data = (await res.json()) as { translated?: string; error?: string };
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
      const fills = rootRef.current?.querySelectorAll<HTMLElement>(".dossier-meter-fill");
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

  const formatTag = (tag: string) =>
    tag
      .replace(/-/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase());

  const cleanTags = sanitizeEnglishTags([
    ...game.genres,
    ...game.themes,
    ...game.mechanicsTags,
    ...game.perspectives,
    ...game.gameModes,
    ...game.keywords,
  ]);
  const allTags = cleanTags.map(formatTag).slice(0, 16);

  const verdictText = rawVerdictSource;
  const hasJapaneseVerdict = Boolean(
    verdictText && HAS_JAPANESE_REGEX.test(verdictText)
  );
  const translatedVerdict = translatedVerdictMap[game.id] ?? null;
  const isTranslatingVerdict =
    hasJapaneseVerdict && !translatedVerdict && !verdictFailedMap[game.id];
  const displayedVerdict = translatedVerdict ?? verdictText;
  const selectedCountry = getEshopCountry(countryCode);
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

  const matchedText =
    curatedNote?.pulledBy ||
    (scores?.matchedPulledBy.length
      ? scores.matchedPulledBy.join(" | ")
      : scores?.matchedTags.length
        ? scores.matchedTags.map(formatTag).join(", ")
        : null);

  const perfText = formatPerfLabel(game.switchPerfTier);
  const rawCaveat = curatedNote?.caveat?.trim() || game.postLaunchNote || null;
  const distinctCaveat =
    rawCaveat &&
    rawCaveat.toLowerCase() !== perfText.toLowerCase() &&
    !rawCaveat.toLowerCase().includes("30fps") &&
    !rawCaveat.toLowerCase().includes("no switch 2 upgrade") &&
    !rawCaveat.toLowerCase().includes("minimal caveats")
      ? rawCaveat
      : game.isCloudVersion
        ? "Requires constant high-speed internet"
        : !game.regionsAvailable.includes("US") && game.regionsAvailable.includes("JP")
          ? game.supportsEnglish
            ? "JP eShop exclusive | English supported"
            : "JP eShop exclusive | Japanese only"
          : game.postLaunchNote || null;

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
        {/* Header */}
        <div className="shrink-0 z-10 flex items-center justify-between px-5 py-3.5 bg-[#15181e]/95 border-b border-[#252a34] backdrop-blur-sm">
          <div>
            <span className="text-[11px] font-mono uppercase tracking-wider text-[#68707d]">
              Game Title
            </span>
            <h2 className="text-base font-semibold text-[#edeff2] line-clamp-1">
              {game.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={handleAnimatedClose}
            className="p-1.5 rounded hover:bg-[#1c2028] text-[#9ba3b0] hover:text-[#edeff2] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <OverlayScrollArea className="flex-1" scrollClassName="p-5 space-y-6">
          {/* Top Overview */}
          <div className="flex gap-4">
            <div className="relative w-36 aspect-video shrink-0 rounded border border-[#252a34] bg-[#0b0d11] overflow-hidden self-start">
              {(() => {
                const optimized = getOptimizedCoverUrl(game.coverUrl, 640);
                const coverSrc =
                  failedUrl && failedUrl === optimized && game.coverUrl !== optimized
                    ? game.coverUrl
                    : optimized;
                return coverSrc && failedUrl !== coverSrc ? (
                  <Image
                    src={coverSrc}
                    alt={game.title}
                    fill
                    unoptimized
                    loading="eager"
                    decoding="async"
                    sizes="144px"
                    onError={() => setFailedUrl(coverSrc)}
                    className="object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-xs text-[#68707d] font-mono">
                    No Art
                  </div>
                );
              })()}
            </div>
            <div className="flex-1 min-w-0 flex flex-col justify-between gap-2.5">
              <dl className="grid grid-cols-[68px_1fr] gap-x-3 gap-y-1.5 text-xs items-baseline">
                <dt className="text-[11px] font-mono text-[#68707d]">Publisher</dt>
                <dd
                  className="text-[#edeff2] truncate"
                  title={game.publisherName || "Unknown"}
                >
                  {game.publisherName || "Unknown"}
                </dd>

                <dt className="text-[11px] font-mono text-[#68707d]">Released</dt>
                <dd className="text-[#edeff2] tabular-nums">
                  {game.switchReleaseYear ?? game.firstReleaseYear ?? "—"}
                  {game.firstReleaseYear &&
                    game.switchReleaseYear &&
                    game.firstReleaseYear !== game.switchReleaseYear && (
                      <span className="text-[#68707d]">
                        {" "}
                        | Orig. {game.firstReleaseYear}
                      </span>
                    )}
                </dd>

                <dt className="text-[11px] font-mono text-[#68707d]">Release</dt>
                <dd className="text-[#9ba3b0]">
                  {formatTierLabel(game.productionTier)} |{" "}
                  {formatOriginLabel(game.releaseOrigin)}
                </dd>
              </dl>

              {(game.hasPhysical ||
                game.hasDemo ||
                game.hasSwitch2Upgrade ||
                game.isCloudVersion) && (
                <div className="flex flex-wrap gap-1.5">
                  {game.hasPhysical && (
                    <span className="px-1.5 py-0.5 text-[10px] font-mono border border-[#252a34] bg-[#1c2028] text-[#9ba3b0] rounded">
                      Physical
                    </span>
                  )}
                  {game.hasDemo && (
                    <span className="px-1.5 py-0.5 text-[10px] font-mono border border-[#252a34] bg-[#1c2028] text-[#3fb978] rounded">
                      Free Demo
                    </span>
                  )}
                  {game.hasSwitch2Upgrade && (
                    <span className="px-1.5 py-0.5 text-[10px] font-mono border border-[#252a34] bg-[#1c2028] text-[#edeff2] rounded">
                      Switch 2 Upgrade
                    </span>
                  )}
                  {game.isCloudVersion && (
                    <span className="px-1.5 py-0.5 text-[10px] font-mono border border-[#252a34] bg-[#1c2028] text-[#d99b38] rounded">
                      Cloud Only
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Library Actions */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => {
                onLibraryAction(game, "loved");
                handleAnimatedClose();
              }}
              className="flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium rounded border border-[#252a34] bg-[#1c2028] hover:border-[#c94a43] text-[#edeff2] transition-colors"
            >
              <Heart className="w-3.5 h-3.5 text-[#c94a43]" /> Loved
            </button>
            <button
              type="button"
              onClick={() => {
                onLibraryAction(game, "owned");
                handleAnimatedClose();
              }}
              className="flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium rounded border border-[#252a34] bg-[#1c2028] hover:border-[#3c4454] text-[#edeff2] transition-colors"
            >
              <Check className="w-3.5 h-3.5 text-[#3fb978]" /> Own It
            </button>
            <button
              type="button"
              onClick={() => {
                onLibraryAction(game, "disliked");
                handleAnimatedClose();
              }}
              className="flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium rounded border border-[#252a34] bg-[#1c2028] hover:border-[#3c4454] text-[#9ba3b0] transition-colors"
            >
              <X className="w-3.5 h-3.5" /> Skip
            </button>
          </div>

          {/* 1. Description (1 paragraph directly after library buttons) */}
          {descriptionParagraph && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[11px] font-mono uppercase tracking-wider text-[#68707d]">
                  Description
                </div>
                {hasJapaneseDescription && (
                  <button
                    type="button"
                    disabled={translatingGameId === game.id}
                    onClick={() =>
                      handleToggleTranslate(game.id, descriptionParagraph)
                    }
                    className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-mono rounded bg-transparent hover:bg-[#1c2028] text-[#9ba3b0] hover:text-[#edeff2] transition-colors disabled:opacity-50"
                  >
                    <Languages className="w-3 h-3" />
                    {translatingGameId === game.id
                      ? "Translating..."
                      : showingTranslation
                        ? "Show Original"
                        : "Translate to English"}
                  </button>
                )}
              </div>
              <p className="text-xs text-[#9ba3b0] leading-relaxed">
                {displayedDescription}
              </p>
              {translateErrorGameId === game.id && (
                <p className="text-[11px] text-[#d99b38]">
                  Translation unavailable right now.
                </p>
              )}
            </div>
          )}

          {/* 2. Genres & Tags */}
          {allTags.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-mono uppercase tracking-wider text-[#68707d]">
                Genres & Tags
              </div>
              <div className="flex flex-wrap gap-1.5">
                {allTags.map((tag) => (
                  <span
                    key={tag}
                    className="px-2 py-0.5 text-[11px] rounded bg-[#1c2028] border border-[#252a34] text-[#9ba3b0]"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* 3. Structured Summary Table */}
          <div className="rounded border border-[#252a34] bg-[#0e1014] overflow-hidden text-xs">
            <div className="px-3.5 py-2 border-b border-[#252a34] bg-[#15181e]/60 text-[11px] font-mono uppercase tracking-wider text-[#68707d]">
              Summary
            </div>
            <dl className="divide-y divide-[#252a34]">
              {verdictText && (
                <div className="px-3.5 py-2.5 grid grid-cols-[92px_1fr] gap-3 items-baseline">
                  <dt className="text-[11px] font-mono text-[#68707d]">Verdict</dt>
                  <dd className="text-[#edeff2] leading-relaxed">
                    {isTranslatingVerdict ? (
                      <span className="text-[#9ba3b0] italic">
                        Translating verdict to English...
                      </span>
                    ) : (
                      displayedVerdict
                    )}
                  </dd>
                </div>
              )}
              {matchedText && (
                <div className="px-3.5 py-2.5 grid grid-cols-[92px_1fr] gap-3 items-baseline">
                  <dt className="text-[11px] font-mono text-[#68707d]">Matched On</dt>
                  <dd className="text-[#9ba3b0]">{matchedText}</dd>
                </div>
              )}
              <div className="px-3.5 py-2.5 grid grid-cols-[92px_1fr] gap-3 items-baseline">
                <dt className="text-[11px] font-mono text-[#68707d]">Performance</dt>
                <dd className="text-[#9ba3b0]">{perfText}</dd>
              </div>
              {distinctCaveat && (
                <div className="px-3.5 py-2.5 grid grid-cols-[92px_1fr] gap-3 items-baseline">
                  <dt className="text-[11px] font-mono text-[#68707d]">Notes</dt>
                  <dd className="text-[#d99b38]">{distinctCaveat}</dd>
                </div>
              )}
              {game.isDiscountSpam && (
                <div className="px-3.5 py-2.5 grid grid-cols-[92px_1fr] gap-3 items-baseline">
                  <dt className="text-[11px] font-mono text-[#c94a43]">Warning</dt>
                  <dd className="flex items-center gap-1.5 text-[#c94a43]">
                    <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                    Flagged by Discount-Spam Detector
                  </dd>
                </div>
              )}
            </dl>
          </div>

          {/* 4. Dedicated Specs & Details Table */}
          <div className="space-y-2">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#68707d]">
              Game Details
            </div>
            <div className="border border-[#252a34] rounded overflow-hidden text-xs">
              <table className="w-full text-left">
                <tbody className="divide-y divide-[#252a34] bg-[#0e1014]">
                  <tr>
                    <th className="py-2 px-3 w-40 font-mono text-[11px] font-normal text-[#68707d]">
                      English Supported
                    </th>
                    <td className="py-2 px-3 text-[#edeff2]">
                      {game.supportsEnglish ? "Yes" : "No"}
                    </td>
                  </tr>
                  <tr>
                    <th className="py-2 px-3 w-40 font-mono text-[11px] font-normal text-[#68707d]">
                      Main Playtime
                    </th>
                    <td className="py-2 px-3 font-mono tabular-nums text-[#edeff2]">
                      {game.hltbMainH ? `${game.hltbMainH}h` : "Not recorded"}
                    </td>
                  </tr>
                  <tr>
                    <th className="py-2 px-3 w-40 font-mono text-[11px] font-normal text-[#68707d]">
                      Completionist Time
                    </th>
                    <td className="py-2 px-3 font-mono tabular-nums text-[#9ba3b0]">
                      {game.hltbCompH ? `${game.hltbCompH}h` : "Not recorded"}
                    </td>
                  </tr>
                  <tr>
                    <th className="py-2 px-3 w-40 font-mono text-[11px] font-normal text-[#68707d]">
                      Compatibility
                    </th>
                    <td className="py-2 px-3 text-[#9ba3b0]">
                      {formatConsoleLabel(game.targetConsole)}
                    </td>
                  </tr>
                  <tr>
                    <th className="py-2 px-3 w-40 font-mono text-[11px] font-normal text-[#68707d]">
                      Play Modes
                    </th>
                    <td className="py-2 px-3 text-[#9ba3b0]">
                      {game.gameModes.length > 0
                        ? game.gameModes.join(" | ")
                        : "Single player"}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* 5. 4 Hairline Signal Meters */}
          {scores && (
            <div className="space-y-3.5">
              <div className="text-[11px] font-mono uppercase tracking-wider text-[#68707d]">
                Score
              </div>
              <MeterRow
                label="Taste Match"
                value={scores.tasteMatch}
                hint={
                  scores.matchedTags.length > 0
                    ? `Fits your preferences: ${scores.matchedTags.map(formatTag).join(", ")}`
                    : "How closely this game matches your genres and filters"
                }
              />
              <MeterRow
                label="Overall Rating"
                value={game.effectiveQualityScore}
                hint={`Critics ${game.criticScore ?? "—"}/100 (${game.criticCount} reviews) | Players ${game.userScore ?? "—"}/100 (${game.userCount})${game.postLaunchRedemption ? " | Improved with updates" : ""}`}
              />
              <MeterRow
                label="Track Record"
                value={game.craftLegitimacyScore}
                hint={`Publisher reputation and sustained interest (${game.wikiPageviews30d.toLocaleString()} monthly Wikipedia readers)`}
              />
              <MeterRow
                label="Hidden Gem"
                value={scores.hiddenGem}
                hint={formatHiddenGemHint(scores.hiddenGem)}
              />
            </div>
          )}

          {/* 6. Regional Offers Table */}
          <div className="space-y-2">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#68707d]">
              Regional Availability & Pricing
            </div>
            <div className="border border-[#252a34] rounded overflow-hidden text-xs">
              <table className="w-full text-left font-mono tabular-nums">
                <thead className="bg-[#1c2028] text-[#9ba3b0] text-[11px]">
                  <tr>
                    <th className="py-2 px-3">Region</th>
                    <th className="py-2 px-3">Status</th>
                    <th className="py-2 px-3">
                      {selectedCountry.currency === "USD"
                        ? "USD Equiv"
                        : `${selectedCountry.currency} Equiv`}
                    </th>
                    <th className="py-2 px-3">Link</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#252a34] bg-[#0e1014]">
                  {game.offers.map((o) => (
                    <tr key={o.region}>
                      <td className="py-2 px-3 text-[#edeff2]">{o.region}</td>
                      <td className="py-2 px-3 text-[#9ba3b0]">
                        {o.salesStatus}
                        {o.discountPct > 0 && !game.isDiscountSpam
                          ? ` (-${o.discountPct}%)`
                          : ""}
                      </td>
                      <td className="py-2 px-3 text-[#edeff2]">
                        {o.priceUsdEquiv != null
                          ? formatPriceFromUsd(
                              o.priceUsdEquiv,
                              selectedCountry.countryCode,
                              fxRates
                            )
                          : "—"}
                      </td>
                      <td className="py-2 px-3">
                        {o.eshopUrl ? (
                          <a
                            href={o.eshopUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[#9ba3b0] hover:text-[#edeff2]"
                          >
                            eShop <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* 6. DLC & Add-ons */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="text-[11px] font-mono uppercase tracking-wider text-[#68707d]">
                DLC &amp; Add-ons
              </div>
              {!isLoadingDlc && dlcs.length > 0 && (
                <span className="text-[11px] font-mono text-[#68707d]">
                  {dlcs.length} found
                </span>
              )}
            </div>
            {isLoadingDlc ? (
              <div className="rounded border border-[#252a34] bg-[#0e1014] p-3 space-y-2">
                <div className="h-3 w-3/4 rounded skeleton-shimmer" />
                <div className="h-3 w-1/2 rounded skeleton-shimmer" />
              </div>
            ) : dlcs.length === 0 ? (
              <div className="rounded border border-[#252a34] bg-[#0e1014] px-3.5 py-2.5 text-[11px] text-[#68707d]">
                No standalone DLC or expansion passes found on eShop.
              </div>
            ) : (
              <div className="border border-[#252a34] rounded overflow-hidden">
                <table className="w-full text-xs text-left font-mono">
                  <thead className="bg-[#1c2028] text-[#68707d] text-[10px] uppercase">
                    <tr>
                      <th className="py-2 px-3">Add-on</th>
                      <th className="py-2 px-3">Price</th>
                      <th className="py-2 px-3">Link</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#252a34] bg-[#0e1014]">
                    {dlcs.map((dlc) => (
                      <tr key={dlc.id}>
                        <td className="py-2 px-3">
                          <div className="font-sans text-[#edeff2] leading-snug">
                            {dlc.title}
                          </div>
                          {dlc.releaseDate && (
                            <div className="text-[10px] text-[#68707d] mt-0.5">
                              {dlc.region} | {dlc.releaseDate}
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap text-[#edeff2]">
                          <span>
                            {dlc.currentPriceUsd != null && dlc.currentPriceUsd > 0
                              ? formatPriceFromUsd(
                                  dlc.currentPriceUsd,
                                  selectedCountry.countryCode,
                                  fxRates
                                )
                              : dlc.priceFormatted ?? "—"}
                          </span>
                          {dlc.discountPct > 0 && (
                            <span className="ml-1 text-[10px] text-[#3fb978]">
                              (-{dlc.discountPct}%)
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          {dlc.eshopUrl ? (
                            <a
                              href={dlc.eshopUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-[#9ba3b0] hover:text-[#edeff2]"
                            >
                              eShop <ExternalLink className="w-3 h-3" />
                            </a>
                          ) : (
                            "—"
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Direct Verification Links */}
          <div className="pt-2 border-t border-[#252a34] flex flex-wrap gap-2">
            {game.wikipediaUrl && (
              <a
                href={game.wikipediaUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono border border-[#252a34] rounded bg-[#1c2028] hover:border-[#3c4454] text-[#edeff2]"
              >
                Wikipedia <ExternalLink className="w-3 h-3" />
              </a>
            )}
            {game.igdbUrl && (
              <a
                href={game.igdbUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono border border-[#252a34] rounded bg-[#1c2028] hover:border-[#3c4454] text-[#edeff2]"
              >
                IGDB <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        </OverlayScrollArea>
      </aside>
    </div>
  );
}
