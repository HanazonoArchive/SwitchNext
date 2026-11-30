export type ConsoleTarget = "switch1" | "switch2";
export type GameConsoleCompatibility = "switch1" | "switch2" | "both";
export type EditionType = "base" | "deluxe_bundle" | "switch2_edition" | "dlc";
export type ProductionTier =
  | "aaa"
  | "aa"
  | "indie_craft"
  | "retro_reissue"
  | "suspected_slop";
export type ReleaseOrigin =
  | "modern_original"
  | "modern_port_or_remaster"
  | "retro_reissue";
export type SwitchPerfTier =
  | "solid_60"
  | "stable_30"
  | "compromised"
  | "cloud"
  | "unknown";
export type SlopRisk = "none" | "suspicious" | "high";
export type RegionCode = "US" | "EU" | "JP";

export type DiscoveryMode =
  | "all"
  | "balanced"
  | "top_rated"
  | "new_releases"
  | "hidden_gems"
  | "on_sale"
  | "short_picks"
  | "coop_party"
  | "free_demos"
  | "physical_editions"
  | "switch2_picks"
  | "import_exclusives";

export type LibraryStatus = "loved" | "owned" | "disliked";

export interface LibraryEntry {
  gameId: number;
  canonicalGameId: string;
  title: string;
  status: LibraryStatus;
}

export interface EshopOffer {
  region: RegionCode;
  nsuid: string | null;
  productCode: string | null;
  salesStatus: string;
  currency: string;
  regularPrice: number | null;
  salePrice: number | null;
  priceUsdEquiv: number | null;
  discountPct: number;
  hasDemo: boolean;
  eshopUrl: string | null;
}

export interface GameRecord {
  id: number;
  canonicalGameId: string;
  editionType: EditionType;
  slug: string;
  title: string;
  normalizedTitle: string;
  alternativeNames: string[];
  igdbId: number | null;
  wikidataQid: string | null;
  wikipediaTitle: string | null;
  wikipediaUrl: string | null;
  igdbUrl: string | null;
  coverUrl: string | null;
  summary: string | null;

  targetConsole: GameConsoleCompatibility;
  hasSwitch2Upgrade: boolean;
  ns2CompatibilityCode: number | null;
  firstReleaseYear: number | null;
  switchReleaseYear: number | null;
  regionsAvailable: RegionCode[];
  isDelisted: boolean;
  hasPhysical: boolean;
  physicalOnly: boolean;
  supportedLanguages: string[];
  supportsEnglish: boolean;
  hasDemo: boolean;
  isCloudVersion: boolean;
  includedInNso: boolean;

  lowestPriceUsdEquiv: number | null;
  lowestSaleUsdEquiv: number | null;
  bestDiscountPct: number;

  criticScore: number | null;
  criticCount: number;
  userScore: number | null;
  userCount: number;
  bayesianScore: number;
  effectiveQualityScore: number;
  isUnrated?: boolean;
  hltbMainH: number | null;
  hltbCompH: number | null;
  wikiPageviews30d: number;
  eshopPopularityRank: number | null;
  reportedSalesMillions: number | null;
  hiddenGemScore: number;

  publisherName: string | null;
  publisherLegitimacyEb?: number;
  isSlopMill?: boolean;
  productionTier: ProductionTier;
  releaseOrigin: ReleaseOrigin;
  craftLegitimacyScore: number;
  isDiscountSpam: boolean;
  cloneRiskScore: number;
  cloneTargetTitle: string | null;
  slopRisk: SlopRisk;
  postLaunchRedemption: boolean;
  postLaunchNote: string | null;

  genres: string[];
  themes: string[];
  keywords: string[];
  gameModes: string[];
  perspectives: string[];
  mechanicsTags: string[];
  similarIgdbIds: number[];
  franchiseId: number | null;
  franchiseName: string | null;
  difficultyTier: number | null;
  handHoldingLevel: number | null;
  switchPerfTier: SwitchPerfTier;
  oneLineHook: string | null;

  offers: EshopOffer[];
}

export type ViewMode = "tile" | "list" | "detailed";
export type SortOrder =
  | "recommended"
  | "highest_match"
  | "lowest_match"
  | "top_rated"
  | "hidden_gems"
  | "lowest_price"
  | "biggest_discount"
  | "shortest"
  | "newest";

export interface DiscoverFilters {
  consoleTarget: ConsoleTarget;
  mode: DiscoveryMode;
  prompt?: string;
  hideSlop: boolean;
  originFilter:
    | "modern_and_remasters"
    | "originals_only"
    | "remasters_only"
    | "retro_only"
    | "all";
  scaleFilter: "any" | "aaa_only" | "aa_only" | "aaa_aa" | "indie_gems";
  regionFilter: "ALL" | "US_EU" | RegionCode | "JP_EXCLUSIVE";
  requireEnglish: boolean;
  formatFilter:
    | "any"
    | "physical"
    | "physical_only"
    | "digital"
    | "nso"
    | "delisted";
  requireDemo: boolean;
  hideCloud: boolean;
  excludeSameFranchise: boolean;
  onSaleOnly: boolean;
  maxPriceUsd: number | null;
  maxHours: number | null;
  minScore: number | null;
  genre: string | null;
  genres?: string[];
  coopOnly: boolean;
  starterVibes?: string[];
  modelTier?: "deepseek-flash" | "deepseek-v4-pro";
}

export interface ScoreBreakdown {
  composite: number;
  quality: number;
  tasteMatch: number;
  graphMatch: number;
  hiddenGem: number;
  dealValue: number;
  craftLegitimacy: number;
  matchedPulledBy: string[];
  matchedTags: string[];
}

export interface RankedGame {
  game: GameRecord;
  scores: ScoreBreakdown;
}

export interface CuratedPick {
  game: GameRecord;
  scores: ScoreBreakdown;
  shelf: string;
  pulledBy: string;
  fitSummary: string;
  caveat: string;
}

export interface DiscoverResponse {
  shelves: {
    name: string;
    subtitle: string;
    picks: CuratedPick[];
  }[];
  browseResults: RankedGame[];
  meta: {
    aiCurated: boolean;
    cacheHit: boolean;
    totalEligible: number;
    browseTotal?: number;
    availableGenres?: string[];
    candidatesSentToAi: number;
    promptTokensApprox: number;
    coldStart: boolean;
    dataSourceMode: "postgres";
    page: number;
    pageSize: number;
    totalPages: number;
    plannedOverrides?: Record<string, unknown>;
  };
}

export interface DlcItem {
  id: string;
  title: string;
  region: RegionCode;
  releaseDate: string | null;
  regularPriceUsd: number | null;
  currentPriceUsd: number | null;
  discountPct: number;
  priceFormatted: string | null;
  eshopUrl: string | null;
  excerpt: string | null;
}
