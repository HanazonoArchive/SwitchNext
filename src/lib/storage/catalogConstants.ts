import type { DiscoverFilters, DiscoveryMode, SortOrder } from "../types";

export const PAGE_SIZE = 48;

export const DEFAULT_GENRES: string[] = [
  "Action",
  "Adventure",
  "Animal Life",
  "Arcade",
  "Board Game",
  "Communication",
  "Cooking",
  "Education",
  "Extreme",
  "Fighting",
  "First-Person",
  "First-Person Shooter",
  "Football",
  "Golf",
  "Health & Fitness",
  "Indie",
  "Lifestyle",
  "Multiplayer",
  "Music",
  "Other",
  "Party",
  "Platformer",
  "Practical",
  "Puzzle",
  "Racing",
  "RPG",
  "Shooter",
  "Simulation",
  "Sports",
  "Strategy",
  "Study",
  "Tennis",
  "Training",
  "Utility",
  "Video",
];

export const DEFAULT_FILTERS: DiscoverFilters = {
  consoleTarget: "switch1",
  mode: "balanced",
  prompt: "",
  hideSlop: true,
  originFilter: "modern_and_remasters",
  scaleFilter: "any",
  regionFilter: "ALL",
  requireEnglish: false,
  formatFilter: "any",
  requireDemo: false,
  hideCloud: true,
  excludeSameFranchise: false,
  onSaleOnly: false,
  maxPriceUsd: null,
  maxHours: null,
  minScore: null,
  genre: null,
  genres: [],
  coopOnly: false,
  starterVibes: [],
};

export const DISCOVERY_MODES: Array<{ id: DiscoveryMode; label: string }> = [
  { id: "all", label: "All" },
  { id: "balanced", label: "Balanced" },
  { id: "top_rated", label: "Top Rated" },
  { id: "new_releases", label: "New Releases" },
  { id: "hidden_gems", label: "Hidden Gems" },
  { id: "on_sale", label: "Best Value & Sales" },
  { id: "short_picks", label: "Under 20h" },
  { id: "coop_party", label: "Co-op & Party" },
  { id: "free_demos", label: "Free Demos" },
  { id: "physical_editions", label: "Physical" },
  { id: "switch2_picks", label: "Switch 2" },
  { id: "import_exclusives", label: "Imports & Niche" },
];

export const SORT_OPTIONS: Array<{ value: SortOrder; label: string }> = [
  { value: "recommended", label: "Sort: Recommended" },
  { value: "top_rated", label: "Sort: Highest Rated" },
  { value: "hidden_gems", label: "Sort: Hidden Gems" },
  { value: "lowest_price", label: "Sort: Lowest Price" },
  { value: "biggest_discount", label: "Sort: Biggest Sale" },
  { value: "shortest", label: "Sort: Shortest Story" },
  { value: "newest", label: "Sort: Newest Release" },
];

export const VALID_CONSOLES = new Set<string>(["switch1", "switch2"]);
export const VALID_MODES = new Set<string>(DISCOVERY_MODES.map((m) => m.id));
export const VALID_ORIGINS = new Set<string>([
  "modern_and_remasters",
  "originals_only",
  "remasters_only",
  "retro_only",
  "all",
]);
export const VALID_SCALES = new Set<string>([
  "any",
  "aaa_only",
  "aa_only",
  "aaa_aa",
  "indie_gems",
]);
export const VALID_REGIONS = new Set<string>([
  "ALL",
  "US_EU",
  "US",
  "EU",
  "JP",
  "JP_EXCLUSIVE",
]);
export const VALID_FORMATS = new Set<string>([
  "any",
  "physical",
  "physical_only",
  "digital",
  "nso",
  "delisted",
]);
export const VALID_SORTS = new Set<string>(SORT_OPTIONS.map((s) => s.value));
export const VALID_MODEL_TIERS = new Set<string>([
  "deepseek-flash",
  "deepseek-v4-pro",
]);
export const SAFE_TAG_REGEX = /^[\p{L}\p{N}&+/' .-]+$/u;
