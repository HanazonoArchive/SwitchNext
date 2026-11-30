"use client";

import { useCallback, useEffect, useState } from "react";
import type { LiveOfferUpdate } from "@/app/api/prices/route";
import { HAS_JAPANESE_REGEX } from "@/components/dossier/dossierFormatters";
import type { PersonalizedGameFitResult } from "@/lib/catalog/gameLookup";
import type { DlcItem, EshopOffer, GameRecord, LibraryEntry } from "@/lib/types";

/**
 * Shared client data loader for Decision Dossier views (`/game/[slug]` and drawer):
 * handles Japanese verdict/description translation, eShop DLC lookup, and live store price checks.
 */
export function useGameDossierData(
  game: GameRecord | null,
  rawVerdictSource: string | null
) {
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

  return {
    translatedMap,
    translatedVerdictMap,
    verdictFailedMap,
    showOriginalMap,
    translatingGameId,
    translateErrorGameId,
    dlcCacheByGameId,
    liveOffersByGameId,
    handleToggleTranslate,
  };
}

/**
 * Computes real personalized Taste Match & skipped-game overlap for a single dossier game
 * against the user's browser `My Library` entries.
 */
export function usePersonalizedGameFit(
  gameId: number,
  library: LibraryEntry[],
  isMounted: boolean
) {
  const [fitState, setFitState] = useState<{
    key: string;
    result: PersonalizedGameFitResult | null;
  }>({ key: "", result: null });

  const libraryKey =
    isMounted && library.length > 0
      ? `${gameId}:${[...library]
          .map((e) => `${e.gameId}:${e.status}`)
          .sort()
          .join(",")}`
      : "";

  useEffect(() => {
    if (!libraryKey) return;
    let cancelled = false;
    const controller = new AbortController();

    fetch("/api/games/fit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ gameId, library }),
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error("Failed to compute personalized fit");
        return (await res.json()) as PersonalizedGameFitResult;
      })
      .then((result) => {
        if (!cancelled) {
          setFitState({ key: libraryKey, result });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFitState({ key: libraryKey, result: null });
        }
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [gameId, library, libraryKey]);

  const isLoadingFit = Boolean(libraryKey) && fitState.key !== libraryKey;
  const fitResult =
    libraryKey && fitState.key === libraryKey ? fitState.result : null;

  return { fitResult, isLoadingFit };
}
