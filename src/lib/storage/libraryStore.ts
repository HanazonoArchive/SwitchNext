import { sanitizeTextInput } from "../security/inputSanitizer";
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

/**
 * Validates and sanitizes an imported JSON library backup file (capped at 300 entries).
 */
export function sanitizeImportedLibraryJson(rawText: string): LibraryEntry[] | null {
  try {
    const parsed = JSON.parse(rawText);
    if (!Array.isArray(parsed)) return null;
    const sanitized: LibraryEntry[] = [];
    for (const item of parsed) {
      if (sanitized.length >= 300) break;
      if (
        !item ||
        typeof item !== "object" ||
        !Number.isSafeInteger(item.gameId) ||
        item.gameId <= 0 ||
        item.gameId > 10_000_000 ||
        typeof item.canonicalGameId !== "string" ||
        typeof item.title !== "string" ||
        (item.status !== "loved" &&
          item.status !== "owned" &&
          item.status !== "disliked")
      ) {
        continue;
      }
      const canonicalGameId = sanitizeTextInput(item.canonicalGameId, 120);
      const title = sanitizeTextInput(item.title, 200);
      if (!canonicalGameId || !title) continue;
      sanitized.push({
        gameId: item.gameId,
        canonicalGameId,
        title,
        status: item.status,
      });
    }
    return sanitized;
  } catch {
    return null;
  }
}
