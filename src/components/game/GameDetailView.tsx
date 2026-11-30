"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { GameCard } from "@/components/GameCard";
import { OverlayScrollArea } from "@/components/OverlayScroll";
import { DossierDetailsAndMeters } from "@/components/dossier/DossierDetailsAndMeters";
import { DossierHero } from "@/components/dossier/DossierHero";
import { DossierOffersAndDlc } from "@/components/dossier/DossierOffersAndDlc";
import { DossierSummaryAndTags } from "@/components/dossier/DossierSummaryAndTags";
import {
  buildDossierMetadata,
  HAS_JAPANESE_REGEX,
} from "@/components/dossier/dossierFormatters";
import { AppHeader } from "@/components/layout/AppHeader";
import { useFxRates } from "@/hooks/useFxRates";
import { useGameDossierData } from "@/hooks/useGameDossierData";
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
  const {
    library,
    prefs,
    lovedCount,
    libraryStatusMap,
    setLibraryStatus,
    setCountryCode,
  } = useUserStores();
  const fxRates = useFxRates(initialFxRates);

  const rawVerdictSource = game.oneLineHook || game.summary;
  const {
    translatedMap,
    translatedVerdictMap,
    verdictFailedMap,
    showOriginalMap,
    translatingGameId,
    translateErrorGameId,
    dlcCacheByGameId,
    liveOffersByGameId,
    handleToggleTranslate,
  } = useGameDossierData(game, rawVerdictSource);

  const meta = buildDossierMetadata(game, scores);
  const hasJapaneseVerdict = Boolean(
    rawVerdictSource && HAS_JAPANESE_REGEX.test(rawVerdictSource)
  );
  const translatedVerdict = translatedVerdictMap[game.id] ?? null;
  const isTranslatingVerdict =
    hasJapaneseVerdict && !translatedVerdict && !verdictFailedMap[game.id];
  const isVerdictTranslated = Boolean(translatedVerdict);
  const displayedVerdict = translatedVerdict ?? rawVerdictSource;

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
        <main className="max-w-6xl mx-auto space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#252a34]">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={handleBack}
                className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#252a34] bg-[#15181e] hover:border-[#3c4454] text-xs text-[#9ba3b0] hover:text-[#edeff2] transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back
              </button>

              <span
                title={meta.ratingTooltip}
                className={`shrink-0 inline-flex items-center justify-center min-w-10 h-10 px-2 rounded border font-mono tabular-nums text-base font-bold leading-none ${meta.ratingStyle.badgeClass}`}
              >
                {meta.ratingDisplay}
              </span>

              <div className="min-w-0">
                <span className="block text-[11px] font-mono uppercase tracking-wider text-[#68707d]">
                  Game Dossier
                </span>
                <h1 className="text-lg sm:text-xl font-semibold text-[#edeff2] leading-tight">
                  {game.title}
                </h1>
              </div>
            </div>

            <Link
              href="/browse"
              className="text-xs text-[#9ba3b0] hover:text-[#edeff2] transition-colors"
            >
              Browse Catalog →
            </Link>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 space-y-6 rounded-lg border border-[#252a34] bg-[#15181e] p-5">
              <DossierHero
                game={game}
                libraryStatus={libraryStatusMap.get(game.id)}
                onLibraryAction={setLibraryStatus}
              />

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
                verdictText={rawVerdictSource}
                isEditorialVerdict={false}
                isVerdictTranslated={isVerdictTranslated}
                isTranslatingVerdict={isTranslatingVerdict}
                displayedVerdict={displayedVerdict}
                matchedText={meta.matchedText}
                perfText={meta.perfText}
                distinctCaveat={meta.distinctCaveat}
              />

              <DossierDetailsAndMeters game={game} scores={scores} />
            </div>

            <div className="lg:col-span-5 rounded-lg border border-[#252a34] bg-[#15181e] p-5">
              <DossierOffersAndDlc
                game={gameWithResolvedOffers}
                dlcs={dlcs}
                isLoadingDlc={isLoadingDlc}
                isLoadingLivePrices={isLoadingLivePrices}
                countryCode={prefs.countryCode}
                fxRates={fxRates}
              />
            </div>
          </div>

          {relatedGames.length > 0 && (
            <section className="space-y-3 pt-4 border-t border-[#252a34]">
              <div>
                <h2 className="text-[15px] font-semibold tracking-tight text-[#edeff2]">
                  Similar &amp; Related Switch Titles
                </h2>
                <p className="text-xs text-[#68707d]">
                  Games sharing the same franchise, IGDB recommendations, or primary genre
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {relatedGames.map((item) => (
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
      </OverlayScrollArea>
    </div>
  );
}
