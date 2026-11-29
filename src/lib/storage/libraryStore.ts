import type { LibraryEntry } from "../types";

const STORAGE_LIBRARY_KEY = "switchnext_library_v1";
const LIBRARY_EVENT = "switchnext:library-changed";
const EMPTY_LIBRARY: LibraryEntry[] = [];

let cachedRawLib: string | null = null;
let cachedParsedLib: LibraryEntry[] = EMPTY_LIBRARY;

export function subscribeLibrary(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(LIBRARY_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(LIBRARY_EVENT, callback);
  };
}

export function getLibrarySnapshot(): LibraryEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_LIBRARY_KEY);
    if (raw === cachedRawLib) return cachedParsedLib;
    cachedRawLib = raw;
    if (!raw) {
      cachedParsedLib = EMPTY_LIBRARY;
    } else {
      const parsed = JSON.parse(raw);
      cachedParsedLib = Array.isArray(parsed) ? parsed : EMPTY_LIBRARY;
    }
    return cachedParsedLib;
  } catch {
    return EMPTY_LIBRARY;
  }
}

export function getServerLibrarySnapshot(): LibraryEntry[] {
  return EMPTY_LIBRARY;
}

export function writeLibrary(next: LibraryEntry[]) {
  try {
    const raw = JSON.stringify(next);
    cachedRawLib = raw;
    cachedParsedLib = next;
    localStorage.setItem(STORAGE_LIBRARY_KEY, raw);
    window.dispatchEvent(new Event(LIBRARY_EVENT));
  } catch {
    // ignore storage errors
  }
}
