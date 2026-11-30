"use client";

import { DEFAULT_COUNTRY_CODE, DEFAULT_USD_FX_RATES } from "@/lib/currency";
import type {
  GameRecord,
  LibraryStatus,
  ScoreBreakdown,
  ViewMode,
} from "@/lib/types";
import { GameCardDetailed } from "./cards/GameCardDetailed";
import { GameCardList } from "./cards/GameCardList";
import { GameCardTile } from "./cards/GameCardTile";
import { buildCardViewModel } from "./cards/gameCardUtils";

interface GameCardProps {
  game: GameRecord;
  scores: ScoreBreakdown;
  pulledBy?: string;
  fitSummary?: string;
  caveat?: string;
  libraryStatus?: LibraryStatus;
  showMatchBadge?: boolean;
  viewMode?: ViewMode;
  countryCode?: string;
  fxRates?: Record<string, number>;
  onSelect: (game: GameRecord) => void;
  onLibraryAction: (game: GameRecord, status: LibraryStatus) => void;
}

export function GameCard({
  game,
  scores,
  pulledBy,
  fitSummary,
  caveat,
  libraryStatus,
  showMatchBadge = false,
  viewMode = "tile",
  countryCode = DEFAULT_COUNTRY_CODE,
  fxRates = DEFAULT_USD_FX_RATES,
  onSelect,
  onLibraryAction,
}: GameCardProps) {
  const vm = buildCardViewModel({
    game,
    scores,
    pulledBy,
    fitSummary,
    caveat,
    showMatchBadge,
    countryCode,
    fxRates,
  });

  if (viewMode === "list") {
    return (
      <GameCardList
        game={game}
        vm={vm}
        libraryStatus={libraryStatus}
        onSelect={onSelect}
        onLibraryAction={onLibraryAction}
      />
    );
  }

  if (viewMode === "detailed") {
    return (
      <GameCardDetailed
        game={game}
        vm={vm}
        libraryStatus={libraryStatus}
        onSelect={onSelect}
        onLibraryAction={onLibraryAction}
      />
    );
  }

  return (
    <GameCardTile
      game={game}
      vm={vm}
      libraryStatus={libraryStatus}
      onSelect={onSelect}
      onLibraryAction={onLibraryAction}
    />
  );
}
