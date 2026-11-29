import type { GameRecord, LibraryStatus } from "@/lib/types";
import type { CardViewModel } from "./gameCardUtils";

export interface VariantCardProps {
  game: GameRecord;
  vm: CardViewModel;
  libraryStatus?: LibraryStatus;
  onSelect: (game: GameRecord) => void;
  onLibraryAction: (game: GameRecord, status: LibraryStatus) => void;
}
