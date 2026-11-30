import type { DiscoverResponse } from "../types";

const STORAGE_CACHE_KEY = "switchnext_discover_cache_v17";
const BROWSER_CACHE_TTL_MS = 24 * 3600 * 1000;
const MAX_BROWSER_CACHE_ENTRIES = 16;

interface CachedDiscoverEntry {
  savedAt: number;
  data: DiscoverResponse;
}

export function readBrowserDiscoverCache(key: string): DiscoverResponse | null {
  try {
    const raw = localStorage.getItem(STORAGE_CACHE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, CachedDiscoverEntry>;
    const hit = map[key];
    if (!hit) return null;
    if (Date.now() - hit.savedAt > BROWSER_CACHE_TTL_MS) return null;
    return hit.data;
  } catch {
    return null;
  }
}

export function writeBrowserDiscoverCache(key: string, data: DiscoverResponse) {
  try {
    const raw = localStorage.getItem(STORAGE_CACHE_KEY);
    const map: Record<string, CachedDiscoverEntry> = raw ? JSON.parse(raw) : {};
    map[key] = { savedAt: Date.now(), data };

    const entries = Object.entries(map).sort(
      (a, b) => b[1].savedAt - a[1].savedAt
    );
    const trimmed = Object.fromEntries(entries.slice(0, MAX_BROWSER_CACHE_ENTRIES));
    localStorage.setItem(STORAGE_CACHE_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore quota errors
  }
}
