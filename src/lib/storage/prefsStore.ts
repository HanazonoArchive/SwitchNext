import { DEFAULT_COUNTRY_CODE, isValidEshopCountryCode } from "../currency";
import type { DiscoverFilters, SortOrder, ViewMode } from "../types";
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
} from "./catalogConstants";

const STORAGE_PREFS_KEY = "switchnext_prefs_v1";
const PREFS_EVENT = "switchnext:prefs-changed";

export interface StoredPrefs {
  filters: DiscoverFilters;
  sidebarOpen: boolean;
  viewMode: ViewMode;
  sortBy: SortOrder;
  countryCode: string;
}

export const DEFAULT_PREFS: StoredPrefs = {
  filters: DEFAULT_FILTERS,
  sidebarOpen: true,
  viewMode: "tile",
  sortBy: "recommended",
  countryCode: DEFAULT_COUNTRY_CODE,
};

let cachedRawPrefs: string | null = null;
let cachedParsedPrefs: StoredPrefs = DEFAULT_PREFS;

export function subscribePrefs(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(PREFS_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(PREFS_EVENT, callback);
  };
}

function sanitizePositiveLimit(value: unknown, max: number): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 && value <= max
    ? value
    : null;
}

function sanitizeStoredFilters(
  raw: Partial<DiscoverFilters> | undefined
): DiscoverFilters {
  if (!raw || typeof raw !== "object") return DEFAULT_FILTERS;
  const cleanGenre =
    typeof raw.genre === "string" &&
    raw.genre.trim().length > 0 &&
    SAFE_TAG_REGEX.test(raw.genre.trim())
      ? raw.genre.trim().slice(0, 60)
      : DEFAULT_FILTERS.genre;
  const cleanGenres = Array.isArray(raw.genres)
    ? raw.genres
        .filter(
          (g): g is string =>
            typeof g === "string" &&
            g.trim().length > 0 &&
            SAFE_TAG_REGEX.test(g.trim())
        )
        .map((g) => g.trim().slice(0, 60))
        .slice(0, 20)
    : DEFAULT_FILTERS.genres;
  const cleanVibes = Array.isArray(raw.starterVibes)
    ? raw.starterVibes
        .filter(
          (v): v is string =>
            typeof v === "string" &&
            v.trim().length > 0 &&
            SAFE_TAG_REGEX.test(v.trim())
        )
        .map((v) => v.trim().slice(0, 40))
        .slice(0, 8)
    : DEFAULT_FILTERS.starterVibes;

  return {
    consoleTarget:
      typeof raw.consoleTarget === "string" && VALID_CONSOLES.has(raw.consoleTarget)
        ? (raw.consoleTarget as DiscoverFilters["consoleTarget"])
        : DEFAULT_FILTERS.consoleTarget,
    mode:
      typeof raw.mode === "string" && VALID_MODES.has(raw.mode)
        ? (raw.mode as DiscoverFilters["mode"])
        : DEFAULT_FILTERS.mode,
    prompt:
      typeof raw.prompt === "string"
        ? raw.prompt.slice(0, 240)
        : DEFAULT_FILTERS.prompt,
    hideSlop:
      typeof raw.hideSlop === "boolean" ? raw.hideSlop : DEFAULT_FILTERS.hideSlop,
    originFilter:
      typeof raw.originFilter === "string" && VALID_ORIGINS.has(raw.originFilter)
        ? (raw.originFilter as DiscoverFilters["originFilter"])
        : DEFAULT_FILTERS.originFilter,
    scaleFilter:
      typeof raw.scaleFilter === "string" && VALID_SCALES.has(raw.scaleFilter)
        ? (raw.scaleFilter as DiscoverFilters["scaleFilter"])
        : DEFAULT_FILTERS.scaleFilter,
    regionFilter:
      typeof raw.regionFilter === "string" && VALID_REGIONS.has(raw.regionFilter)
        ? (raw.regionFilter as DiscoverFilters["regionFilter"])
        : DEFAULT_FILTERS.regionFilter,
    requireEnglish:
      typeof raw.requireEnglish === "boolean"
        ? raw.requireEnglish
        : DEFAULT_FILTERS.requireEnglish,
    formatFilter:
      typeof raw.formatFilter === "string" && VALID_FORMATS.has(raw.formatFilter)
        ? (raw.formatFilter as DiscoverFilters["formatFilter"])
        : DEFAULT_FILTERS.formatFilter,
    requireDemo:
      typeof raw.requireDemo === "boolean"
        ? raw.requireDemo
        : DEFAULT_FILTERS.requireDemo,
    hideCloud:
      typeof raw.hideCloud === "boolean"
        ? raw.hideCloud
        : DEFAULT_FILTERS.hideCloud,
    excludeSameFranchise:
      typeof raw.excludeSameFranchise === "boolean"
        ? raw.excludeSameFranchise
        : DEFAULT_FILTERS.excludeSameFranchise,
    onSaleOnly:
      typeof raw.onSaleOnly === "boolean"
        ? raw.onSaleOnly
        : DEFAULT_FILTERS.onSaleOnly,
    maxPriceUsd: sanitizePositiveLimit(raw.maxPriceUsd, 10000),
    maxHours: sanitizePositiveLimit(raw.maxHours, 10000),
    minScore:
      typeof raw.minScore === "number" &&
      Number.isFinite(raw.minScore) &&
      raw.minScore >= 0 &&
      raw.minScore <= 100
        ? raw.minScore
        : DEFAULT_FILTERS.minScore,
    genre: cleanGenre,
    genres: cleanGenres,
    coopOnly:
      typeof raw.coopOnly === "boolean" ? raw.coopOnly : DEFAULT_FILTERS.coopOnly,
    starterVibes: cleanVibes,
    ...(typeof raw.modelTier === "string" && VALID_MODEL_TIERS.has(raw.modelTier)
      ? { modelTier: raw.modelTier as DiscoverFilters["modelTier"] }
      : {}),
  };
}

export function getPrefsSnapshot(): StoredPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_PREFS_KEY);
    if (raw === cachedRawPrefs) return cachedParsedPrefs;
    cachedRawPrefs = raw;
    if (!raw) {
      cachedParsedPrefs = DEFAULT_PREFS;
    } else {
      const parsed = JSON.parse(raw) as Partial<StoredPrefs>;
      cachedParsedPrefs = {
        filters: sanitizeStoredFilters(parsed.filters),
        sidebarOpen:
          typeof parsed.sidebarOpen === "boolean" ? parsed.sidebarOpen : true,
        viewMode:
          parsed.viewMode === "list" ||
          parsed.viewMode === "detailed" ||
          parsed.viewMode === "tile"
            ? parsed.viewMode
            : "tile",
        sortBy:
          typeof parsed.sortBy === "string" && VALID_SORTS.has(parsed.sortBy)
            ? (parsed.sortBy as SortOrder)
            : "recommended",
        countryCode: isValidEshopCountryCode(parsed.countryCode)
          ? parsed.countryCode!
          : DEFAULT_COUNTRY_CODE,
      };
    }
    return cachedParsedPrefs;
  } catch {
    return DEFAULT_PREFS;
  }
}

export function getServerPrefsSnapshot(): StoredPrefs {
  return DEFAULT_PREFS;
}

export function writePrefs(next: StoredPrefs): void {
  try {
    const raw = JSON.stringify(next);
    localStorage.setItem(STORAGE_PREFS_KEY, raw);
    cachedRawPrefs = raw;
    cachedParsedPrefs = next;
    window.dispatchEvent(new Event(PREFS_EVENT));
  } catch {
    // Non-fatal in private mode
  }
}
