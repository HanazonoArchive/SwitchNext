"use client";

import { useRef } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { GameCard } from "@/components/GameCard";
import { OverlayScrollArea } from "@/components/OverlayScroll";
import { DossierDetailsAndMeters } from "@/components/dossier/DossierDetailsAndMeters";
import { DossierHero } from "@/components/dossier/DossierHero";
import {
  DossierDlcCard,
  DossierRegionalOffersCard,
} from "@/components/dossier/DossierOffersAndDlc";
import { DossierSummaryAndTags } from "@/components/dossier/DossierSummaryAndTags";
import {
  buildDossierMetadata,
  buildLibraryVerdict,
  HAS_JAPANESE_REGEX,
} from "@/components/dossier/dossierFormatters";
import { AppFooter } from "@/components/layout/AppFooter";
import { AppHeader } from "@/components/layout/AppHeader";
import { useFxRates } from "@/hooks/useFxRates";
import {
  useGameDossierData,
  usePersonalizedGameFit,
} from "@/hooks/useGameDossierData";
import { useUserStores } from "@/hooks/useUserStores";
import type { FxRatesResponse } from "@/lib/fxService";
import { buildGameUrl } from "@/lib/navigation/browseParams";
import type { GameRecord, RankedGame, ScoreBreakdown } from "@/lib/types";

export function GameDetailView({
  game,
  scores,
  relatedGames,
  initialFxRates = null,
}: {
  game: GameRecord;
  scores: ScoreBreakdown;
  relatedGames: RankedGame[];
  initialFxRates?: FxRatesResponse | null;
}) {
  const router = useRouter();
  const scoreCardInnerRef = useRef<HTMLDivElement | null>(null);
  const {
    isMounted,
    library,
    prefs,
    lovedCount,
    libraryStatusMap,
    setLibraryStatus,
    setCountryCode,
  } = useUserStores();
  const fxRates = useFxRates(initialFxRates);

  const { fitResult, isLoadingFit } = usePersonalizedGameFit(
    game.id,
    library,
    isMounted
  );
  const activeScores = fitResult?.scores ?? scores;
  const meta = buildDossierMetadata(game, activeScores);
  const currentLibraryStatus = libraryStatusMap.get(game.id);
  const otherPositiveCount =
    fitResult?.positiveCount ??
    library.filter(
      (e) =>
        e.gameId !== game.id &&
        (e.status === "loved" || e.status === "owned")
    ).length;
  const otherSkippedCount =
    fitResult?.skippedCount ??
    library.filter((e) => e.gameId !== game.id && e.status === "disliked")
      .length;
  const libraryVerdict = buildLibraryVerdict({
    game,
    scores: activeScores,
    libraryCount: isMounted ? library.length : 0,
    positiveCount: otherPositiveCount,
    skippedCount: otherSkippedCount,
    libraryStatus: currentLibraryStatus,
    dislikedMatchTitles: fitResult?.dislikedMatchTitles,
    isLoadingFit,
  });

  const {
    translatedMap,
    showOriginalMap,
    translatingGameId,
    translateErrorGameId,
    dlcCacheByGameId,
    liveOffersByGameId,
    handleToggleTranslate,
  } = useGameDossierData(game, null);

  const hasJapaneseDescription = Boolean(
    meta.descriptionParagraph && HAS_JAPANESE_REGEX.test(meta.descriptionParagraph)
  );
  const translatedDescription = translatedMap[game.id] ?? null;
  const showingTranslation = Boolean(
    translatedDescription && !showOriginalMap[game.id]
  );
  const displayedDescription = showingTranslation
    ? translatedDescription
    : meta.descriptionParagraph;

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

  const handleBack = () => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
      return;
    }
    router.push("/browse");
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#0e1014] text-[#edeff2]">
      <AppHeader
        activeTab="game"
        libraryCount={library.length}
        lovedCount={lovedCount}
        countryCode={prefs.countryCode}
        onChangeCountryCode={setCountryCode}
      />

      <OverlayScrollArea className="flex-1" scrollClassName="p-4 lg:p-6">
        <main className="max-w-6xl mx-auto space-y-6 pb-8">
          <div>
            <button
              type="button"
              onClick={handleBack}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#252a34] bg-[#15181e] hover:border-[#3c4454] text-xs text-[#9ba3b0] hover:text-[#edeff2] transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back
            </button>
          </div>

          <DossierHero
            game={gameWithResolvedOffers}
            ratingDisplay={meta.ratingDisplay}
            ratingTooltip={meta.ratingTooltip}
            ratingStyle={meta.ratingStyle}
            libraryStatus={libraryStatusMap.get(game.id)}
            onLibraryAction={setLibraryStatus}
          />

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <div className="lg:col-span-7 lg:col-start-1 lg:row-start-1 flex flex-col">
              <DossierSummaryAndTags
                game={game}
                descriptionParagraph={meta.descriptionParagraph}
                hasJapaneseDescription={hasJapaneseDescription}
                displayedDescription={displayedDescription}
                showingTranslation={showingTranslation}
                isTranslatingDescription={translatingGameId === game.id}
                hasTranslateError={translateErrorGameId === game.id}
                onToggleTranslate={() =>
                  meta.descriptionParagraph &&
                  handleToggleTranslate(game.id, meta.descriptionParagraph)
                }
                allTags={meta.allTags}
                verdictText={libraryVerdict}
                isEditorialVerdict={true}
                isVerdictTranslated={false}
                isTranslatingVerdict={false}
                displayedVerdict={libraryVerdict}
                matchedText={meta.matchedText}
                perfText={meta.perfText}
                distinctCaveat={meta.distinctCaveat}
              />
            </div>

            <div className="lg:col-span-7 lg:col-start-1 lg:row-start-2 flex flex-col">
              <DossierDetailsAndMeters
                game={game}
                scores={activeScores}
                showTasteMatch={isMounted && library.length > 0}
                contentRef={scoreCardInnerRef}
              />
            </div>

            <div className="lg:col-span-5 lg:col-start-8 lg:row-start-1 flex flex-col">
              <DossierRegionalOffersCard
                game={gameWithResolvedOffers}
                isLoadingLivePrices={isLoadingLivePrices}
                countryCode={prefs.countryCode}
                fxRates={fxRates}
              />
            </div>

            <div className="lg:col-span-5 lg:col-start-8 lg:row-start-2 flex flex-col">
              <DossierDlcCard
                key={`${game.id}:${dlcs ? dlcs.length : "loading"}`}
                game={gameWithResolvedOffers}
                dlcs={dlcs}
                isLoadingDlc={isLoadingDlc}
                countryCode={prefs.countryCode}
                fxRates={fxRates}
                maxHeightTargetRef={scoreCardInnerRef}
              />
            </div>
          </div>

          {relatedGames.length > 0 && (
            <section className="space-y-3 pt-2">
              <div>
                <h2 className="text-[15px] font-semibold tracking-tight text-[#edeff2]">
                  Similar Switch Games
                </h2>
                <p className="text-xs text-[#68707d]">
                  Related titles in this genre and series
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                {relatedGames.slice(0, 12).map((item) => (
                  <GameCard
                    key={item.game.id}
                    game={item.game}
                    scores={item.scores}
                    libraryStatus={libraryStatusMap.get(item.game.id)}
                    showMatchBadge={false}
                    viewMode="tile"
                    countryCode={prefs.countryCode}
                    fxRates={fxRates}
                    onSelect={(g) => router.push(buildGameUrl(g.slug))}
                    onLibraryAction={setLibraryStatus}
                  />
                ))}
              </div>
            </section>
          )}
        </main>

        <AppFooter className="max-w-6xl mx-auto mt-8" />
      </OverlayScrollArea>
    </div>
  );
}
