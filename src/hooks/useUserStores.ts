"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import {
  getLibrarySnapshot,
  getServerLibrarySnapshot,
  subscribeLibrary,
  writeLibrary,
} from "@/lib/storage/libraryStore";
import {
  getPrefsSnapshot,
  getServerPrefsSnapshot,
  subscribePrefs,
  writePrefs,
} from "@/lib/storage/prefsStore";
import type {
  GameRecord,
  LibraryEntry,
  LibraryStatus,
  ViewMode,
} from "@/lib/types";

const emptySubscribe = () => () => {};

/**
 * Shared client store hook providing SSR-safe access and mutations for `My Library`
 * and persistent workspace preferences across Home, Browse, Game Detail, and Library pages.
 */
export function useUserStores() {
  const isMounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  const library = useSyncExternalStore(
    subscribeLibrary,
    getLibrarySnapshot,
    getServerLibrarySnapshot
  );
  const prefs = useSyncExternalStore(
    subscribePrefs,
    getPrefsSnapshot,
    getServerPrefsSnapshot
  );

  const lovedCount = useMemo(
    () => library.filter((e) => e.status === "loved").length,
    [library]
  );

  const libraryStatusMap = useMemo(
    () => new Map(library.map((e) => [e.gameId, e.status])),
    [library]
  );

  const setLibraryStatus = useCallback(
    (game: GameRecord, status: LibraryStatus) => {
      const curr = getLibrarySnapshot();
      const existing = curr.find((e) => e.gameId === game.id);
      if (existing && existing.status === status) return;
      const without = curr.filter((e) => e.gameId !== game.id);
      writeLibrary([
        ...without,
        {
          gameId: game.id,
          canonicalGameId: game.canonicalGameId,
          title: game.title,
          status,
        },
      ]);
    },
    []
  );

  const removeLibraryEntry = useCallback((gameId: number) => {
    const curr = getLibrarySnapshot();
    writeLibrary(curr.filter((e) => e.gameId !== gameId));
  }, []);

  const toggleQuickLove = useCallback(
    (game: GameRecord) => {
      const curr = getLibrarySnapshot();
      const existing = curr.find((e) => e.gameId === game.id);
      if (existing?.status === "loved") {
        removeLibraryEntry(game.id);
        return;
      }
      setLibraryStatus(game, "loved");
    },
    [removeLibraryEntry, setLibraryStatus]
  );

  const replaceLibrary = useCallback((entries: LibraryEntry[]) => {
    writeLibrary(entries);
  }, []);

  const setCountryCode = useCallback((nextCode: string) => {
    const curr = getPrefsSnapshot();
    writePrefs({ ...curr, countryCode: nextCode });
  }, []);

  const setViewMode = useCallback((nextMode: ViewMode) => {
    const curr = getPrefsSnapshot();
    writePrefs({ ...curr, viewMode: nextMode });
  }, []);

  const setSidebarOpen = useCallback((nextOpen: boolean) => {
    const curr = getPrefsSnapshot();
    writePrefs({ ...curr, sidebarOpen: nextOpen });
  }, []);

  return {
    isMounted,
    library,
    prefs,
    lovedCount,
    libraryStatusMap,
    setLibraryStatus,
    removeLibraryEntry,
    toggleQuickLove,
    replaceLibrary,
    setCountryCode,
    setViewMode,
    setSidebarOpen,
  };
}
