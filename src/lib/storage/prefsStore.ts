import { DEFAULT_COUNTRY_CODE, isValidEshopCountryCode } from "../currency";
import type { DiscoverFilters, SortOrder, ViewMode } from "../types";
import { DEFAULT_FILTERS } from "./catalogConstants";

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
        filters: { ...DEFAULT_FILTERS, ...(parsed.filters ?? {}) },
        sidebarOpen:
          typeof parsed.sidebarOpen === "boolean" ? parsed.sidebarOpen : true,
        viewMode:
          parsed.viewMode === "list" ||
          parsed.viewMode === "detailed" ||
          parsed.viewMode === "tile"
            ? parsed.viewMode
            : "tile",
        sortBy: parsed.sortBy ?? "recommended",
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

export function writePrefs(next: StoredPrefs) {
  try {
    const raw = JSON.stringify(next);
    cachedRawPrefs = raw;
    cachedParsedPrefs = next;
    localStorage.setItem(STORAGE_PREFS_KEY, raw);
    window.dispatchEvent(new Event(PREFS_EVENT));
  } catch {
    // ignore storage errors
  }
}
