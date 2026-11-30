import { sanitizeTextInput } from "../security/inputSanitizer";
import {
  DEFAULT_FILTERS,
  SAFE_TAG_REGEX,
  VALID_CONSOLES,
  VALID_FORMATS,
  VALID_MODEL_TIERS,
  VALID_MODES,
  VALID_ORIGINS,
  VALID_REGIONS,
  VALID_SCALES,
  VALID_SORTS,
} from "../storage/catalogConstants";
import type { DiscoverFilters, SortOrder } from "../types";

export interface BrowseUrlState {
  filters: DiscoverFilters;
  sortBy: SortOrder;
  page: number;
}

type SearchParamInput =
  | URLSearchParams
  | Record<string, string | string[] | undefined>
  | string
  | null
  | undefined;

function toUrlSearchParams(input: SearchParamInput): URLSearchParams {
  if (!input) return new URLSearchParams();
  if (input instanceof URLSearchParams) return input;
  if (typeof input === "string") {
    const clean = input.startsWith("?") ? input.slice(1) : input;
    return new URLSearchParams(clean);
  }
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(input)) {
    if (Array.isArray(v)) {
      const first = v[0];
      if (typeof first === "string") sp.set(k, first);
    } else if (typeof v === "string") {
      sp.set(k, v);
    }
  }
  return sp;
}

function parseBoolParam(raw: string | null, defaultValue: boolean): boolean {
  if (raw === null) return defaultValue;
  if (raw === "1" || raw === "true") return true;
  if (raw === "0" || raw === "false") return false;
  return defaultValue;
}

function parseNumberParam(
  raw: string | null,
  min: number,
  max: number
): number | null {
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
}

function parseTagListParam(
  raw: string | null,
  maxItems: number,
  maxLen: number
): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const chunk of raw.split(",")) {
    const clean = sanitizeTextInput(chunk, maxLen);
    if (!clean || !SAFE_TAG_REGEX.test(clean)) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}

/**
 * Parses URL query parameters into validated discovery filters, sort order, and page number.
 */
export function parseBrowseSearchParams(input: SearchParamInput): BrowseUrlState {
  const sp = toUrlSearchParams(input);

  const rawConsole = sp.get("console");
  const consoleTarget =
    rawConsole && VALID_CONSOLES.has(rawConsole)
      ? (rawConsole as DiscoverFilters["consoleTarget"])
      : DEFAULT_FILTERS.consoleTarget;

  const rawMode = sp.get("mode");
  const mode =
    rawMode && VALID_MODES.has(rawMode)
      ? (rawMode as DiscoverFilters["mode"])
      : DEFAULT_FILTERS.mode;

  const prompt = sp.get("q") ? sanitizeTextInput(sp.get("q")!, 240) : "";

  const rawOrigin = sp.get("origin");
  const originFilter =
    rawOrigin && VALID_ORIGINS.has(rawOrigin)
      ? (rawOrigin as DiscoverFilters["originFilter"])
      : DEFAULT_FILTERS.originFilter;

  const rawScale = sp.get("scale");
  const scaleFilter =
    rawScale && VALID_SCALES.has(rawScale)
      ? (rawScale as DiscoverFilters["scaleFilter"])
      : DEFAULT_FILTERS.scaleFilter;

  const rawRegion = sp.get("region");
  const regionFilter =
    rawRegion && VALID_REGIONS.has(rawRegion)
      ? (rawRegion as DiscoverFilters["regionFilter"])
      : DEFAULT_FILTERS.regionFilter;

  const rawFormat = sp.get("format");
  const formatFilter =
    rawFormat && VALID_FORMATS.has(rawFormat)
      ? (rawFormat as DiscoverFilters["formatFilter"])
      : DEFAULT_FILTERS.formatFilter;

  const parsedGenres = parseTagListParam(
    sp.get("genres") ?? sp.get("genre"),
    20,
    60
  );
  const parsedVibes = parseTagListParam(sp.get("vibes"), 8, 40);

  const rawSort = sp.get("sort");
  const sortBy =
    rawSort && VALID_SORTS.has(rawSort) ? (rawSort as SortOrder) : "recommended";

  const rawPage = Number(sp.get("page") ?? "1");
  const page =
    Number.isFinite(rawPage) && rawPage >= 1
      ? Math.min(1000, Math.trunc(rawPage))
      : 1;

  const rawModelTier = sp.get("tier");
  const modelTier =
    rawModelTier && VALID_MODEL_TIERS.has(rawModelTier)
      ? (rawModelTier as DiscoverFilters["modelTier"])
      : undefined;

  return {
    filters: {
      consoleTarget,
      mode,
      prompt,
      hideSlop: parseBoolParam(sp.get("slop"), DEFAULT_FILTERS.hideSlop),
      originFilter,
      scaleFilter,
      regionFilter,
      requireEnglish: parseBoolParam(
        sp.get("english"),
        DEFAULT_FILTERS.requireEnglish
      ),
      formatFilter,
      requireDemo: parseBoolParam(sp.get("demo"), DEFAULT_FILTERS.requireDemo),
      hideCloud:
        sp.get("cloud") !== null
          ? !parseBoolParam(sp.get("cloud"), false)
          : DEFAULT_FILTERS.hideCloud,
      excludeSameFranchise: parseBoolParam(
        sp.get("noFranchise"),
        DEFAULT_FILTERS.excludeSameFranchise
      ),
      onSaleOnly: parseBoolParam(sp.get("sale"), DEFAULT_FILTERS.onSaleOnly),
      maxPriceUsd: parseNumberParam(sp.get("maxPrice"), 1, 10000),
      maxHours: parseNumberParam(sp.get("maxHours"), 1, 10000),
      minScore: parseNumberParam(sp.get("minScore"), 0, 100),
      genre: parsedGenres[0] ?? null,
      genres: parsedGenres,
      coopOnly: parseBoolParam(sp.get("coop"), DEFAULT_FILTERS.coopOnly),
      starterVibes: parsedVibes,
      ...(modelTier ? { modelTier } : {}),
    },
    sortBy,
    page,
  };
}

/**
 * Serializes browse state to canonical URLSearchParams query string, omitting default values.
 */
export function buildBrowseQueryParams(
  partial: Partial<BrowseUrlState>
): URLSearchParams {
  const filters: DiscoverFilters = {
    ...DEFAULT_FILTERS,
    ...(partial.filters ?? {}),
  };
  const sortBy: SortOrder = partial.sortBy ?? "recommended";
  const page = Math.max(1, Math.min(1000, Math.trunc(partial.page ?? 1)));

  const sp = new URLSearchParams();
  if (filters.consoleTarget !== DEFAULT_FILTERS.consoleTarget) {
    sp.set("console", filters.consoleTarget);
  }
  if (filters.mode !== DEFAULT_FILTERS.mode) {
    sp.set("mode", filters.mode);
  }
  const trimmedPrompt = (filters.prompt ?? "").trim();
  if (trimmedPrompt) {
    sp.set("q", sanitizeTextInput(trimmedPrompt, 240));
  }
  const activeGenres =
    filters.genres && filters.genres.length > 0
      ? filters.genres
      : filters.genre
        ? [filters.genre]
        : [];
  if (activeGenres.length > 0) {
    sp.set("genres", activeGenres.slice(0, 20).join(","));
  }
  if (filters.regionFilter !== DEFAULT_FILTERS.regionFilter) {
    sp.set("region", filters.regionFilter);
  }
  if (filters.requireEnglish) sp.set("english", "1");
  if (filters.onSaleOnly) sp.set("sale", "1");
  if (filters.maxPriceUsd != null && filters.maxPriceUsd > 0) {
    sp.set("maxPrice", String(filters.maxPriceUsd));
  }
  if (filters.maxHours != null && filters.maxHours > 0) {
    sp.set("maxHours", String(filters.maxHours));
  }
  if (filters.minScore != null && filters.minScore >= 0) {
    sp.set("minScore", String(filters.minScore));
  }
  if (!filters.hideSlop) sp.set("slop", "0");
  if (filters.originFilter !== DEFAULT_FILTERS.originFilter) {
    sp.set("origin", filters.originFilter);
  }
  if (filters.scaleFilter !== DEFAULT_FILTERS.scaleFilter) {
    sp.set("scale", filters.scaleFilter);
  }
  if (filters.formatFilter !== DEFAULT_FILTERS.formatFilter) {
    sp.set("format", filters.formatFilter);
  }
  if (filters.requireDemo) sp.set("demo", "1");
  if (!filters.hideCloud) sp.set("cloud", "1");
  if (filters.excludeSameFranchise) sp.set("noFranchise", "1");
  if (filters.coopOnly) sp.set("coop", "1");
  if (filters.starterVibes && filters.starterVibes.length > 0) {
    sp.set("vibes", filters.starterVibes.slice(0, 8).join(","));
  }
  if (filters.modelTier && filters.modelTier !== "deepseek-flash") {
    sp.set("tier", filters.modelTier);
  }
  if (sortBy !== "recommended") {
    sp.set("sort", sortBy);
  }
  if (page > 1) {
    sp.set("page", String(page));
  }
  return sp;
}

/**
 * Formats a clean `/browse` URL string for the supplied state.
 */
export function buildBrowseUrl(partial: Partial<BrowseUrlState> = {}): string {
  const qs = buildBrowseQueryParams(partial).toString();
  return qs ? `/browse?${qs}` : "/browse";
}

/**
 * Formats a canonical game dossier route URL.
 */
export function buildGameUrl(slug: string): string {
  return `/game/${encodeURIComponent(slug)}`;
}
