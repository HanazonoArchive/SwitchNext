"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { animate, createScope, stagger } from "animejs";
import {
  BookMarked,
  ChevronLeft,
  ChevronRight,
  Filter,
  LayoutGrid,
  List,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Rows3,
  Search,
  X,
} from "lucide-react";
import type {
  ConsoleTarget,
  DiscoverFilters,
  DiscoverResponse,
  DiscoveryMode,
  GameRecord,
  LibraryEntry,
  LibraryStatus,
  RankedGame,
  SortOrder,
  ViewMode,
} from "@/lib/types";
import {
  DEFAULT_COUNTRY_CODE,
  DEFAULT_USD_FX_RATES,
  isValidEshopCountryCode,
} from "@/lib/currency";
import { DecisionDossier } from "./DecisionDossier";
import {
  CurrencyCountrySelect,
  StyledCheckbox,
  StyledMultiGenreSelect,
  StyledNumberInput,
  StyledSelect,
} from "./FormControls";
import { GameCard } from "./GameCard";
import { LibraryDrawer } from "./LibraryDrawer";
import { OnboardingQuiz } from "./OnboardingQuiz";
import { OverlayScrollArea } from "./OverlayScroll";
import { ShelfCarousel } from "./ShelfCarousel";
import { DiscoverySkeleton } from "./SkeletonCards";

const STORAGE_LIBRARY_KEY = "switchnext_library_v1";
const STORAGE_PREFS_KEY = "switchnext_prefs_v1";
const STORAGE_CACHE_KEY = "switchnext_discover_cache_v9";
const PAGE_SIZE = 48;
const LIBRARY_EVENT = "switchnext:library-changed";
const PREFS_EVENT = "switchnext:prefs-changed";
const BROWSER_CACHE_TTL_MS = 24 * 3600 * 1000;
const MAX_BROWSER_CACHE_ENTRIES = 16;

const EMPTY_LIBRARY: LibraryEntry[] = [];

const DEFAULT_GENRES = [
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

const DEFAULT_FILTERS: DiscoverFilters = {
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

interface StoredPrefs {
  filters: DiscoverFilters;
  sidebarOpen: boolean;
  viewMode: ViewMode;
  sortBy: SortOrder;
  countryCode: string;
}

const DEFAULT_PREFS: StoredPrefs = {
  filters: DEFAULT_FILTERS,
  sidebarOpen: true,
  viewMode: "tile",
  sortBy: "recommended",
  countryCode: DEFAULT_COUNTRY_CODE,
};

let cachedRawLib: string | null = null;
let cachedParsedLib: LibraryEntry[] = EMPTY_LIBRARY;

function subscribeLibrary(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(LIBRARY_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(LIBRARY_EVENT, callback);
  };
}

function getLibrarySnapshot(): LibraryEntry[] {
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

function getServerLibrarySnapshot(): LibraryEntry[] {
  return EMPTY_LIBRARY;
}

function writeLibrary(next: LibraryEntry[]) {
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

let cachedRawPrefs: string | null = null;
let cachedParsedPrefs: StoredPrefs = DEFAULT_PREFS;

function subscribePrefs(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(PREFS_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(PREFS_EVENT, callback);
  };
}

function getPrefsSnapshot(): StoredPrefs {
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

function getServerPrefsSnapshot(): StoredPrefs {
  return DEFAULT_PREFS;
}

function writePrefs(next: StoredPrefs) {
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

interface CachedDiscoverEntry {
  savedAt: number;
  data: DiscoverResponse;
}

function readBrowserDiscoverCache(key: string): DiscoverResponse | null {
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

function writeBrowserDiscoverCache(key: string, data: DiscoverResponse) {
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

const MODES: Array<{ id: DiscoveryMode; label: string }> = [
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

function buildPageList(current: number, total: number): Array<number | "ellipsis"> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, idx) => idx + 1);
  }
  const pages: Array<number | "ellipsis"> = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);
  if (left > 2) pages.push("ellipsis");
  for (let p = left; p <= right; p++) pages.push(p);
  if (right < total - 1) pages.push("ellipsis");
  pages.push(total);
  return pages;
}

const emptySubscribe = () => () => {};

export function SwitchNextApp() {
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

  const filters = prefs.filters;
  const sidebarOpen = prefs.sidebarOpen;
  const viewMode = prefs.viewMode;
  const sortBy = prefs.sortBy;
  const countryCode = prefs.countryCode;

  const [fxRates, setFxRates] = useState<Record<string, number>>(
    DEFAULT_USD_FX_RATES
  );
  const [promptDraft, setPromptDraft] = useState("");
  const [page, setPage] = useState(1);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const mainScrollWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/fx")
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: { rates?: Record<string, number> } | null) => {
        if (!cancelled && payload?.rates) {
          setFxRates(payload.rates);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const updateCountryCode = (nextCode: string) => {
    const curr = getPrefsSnapshot();
    writePrefs({ ...curr, countryCode: nextCode });
  };

  const scrollWorkspaceTop = () => {
    const scroller =
      mainScrollWrapRef.current?.querySelector(".overlay-scroll-host") ??
      workspaceRef.current?.querySelector(".overlay-scroll-host");
    if (scroller) {
      scroller.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const updateFilters = (
    updater: (prev: DiscoverFilters) => DiscoverFilters
  ) => {
    setPage(1);
    const curr = getPrefsSnapshot();
    writePrefs({ ...curr, filters: updater(curr.filters) });
  };

  const updateViewMode = (nextMode: ViewMode) => {
    const curr = getPrefsSnapshot();
    writePrefs({ ...curr, viewMode: nextMode });
  };

  const updateSortBy = (nextSort: SortOrder) => {
    setPage(1);
    const curr = getPrefsSnapshot();
    writePrefs({ ...curr, sortBy: nextSort });
  };

  const requestKey = useMemo(
    () =>
      JSON.stringify({
        filters,
        library,
        sortBy,
        page,
        pageSize: PAGE_SIZE,
      }),
    [filters, library, sortBy, page]
  );

  const [resultState, setResultState] = useState<{
    key: string;
    nonce: number;
    data: DiscoverResponse | null;
    error: string | null;
    fromBrowserCache: boolean;
  }>({ key: "", nonce: -1, data: null, error: null, fromBrowserCache: false });

  const isUpToDate =
    resultState.key === requestKey && resultState.nonce === refreshNonce;
  const loading = !isUpToDate;
  const data = resultState.data;
  const errorMsg = isUpToDate ? resultState.error : null;

  const [selectedGame, setSelectedGame] = useState<GameRecord | null>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [quizDismissed, setQuizDismissed] = useState(false);
  const [closingSidebar, setClosingSidebar] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const sidebarWrapRef = useRef<HTMLDivElement>(null);
  const sidebarAnimRef = useRef<ReturnType<typeof animate> | null>(null);
  const hasInteractedSidebarRef = useRef(false);
  const wasClosingSidebarRef = useRef(false);
  const resultsRef = useRef<HTMLDivElement>(null);
  const lastForcedNonceRef = useRef(0);

  const toggleSidebar = () => {
    hasInteractedSidebarRef.current = true;
    const curr = getPrefsSnapshot();
    const nextOpen = !curr.sidebarOpen;
    const reduceMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (!nextOpen) {
      const el = sidebarWrapRef.current;
      writePrefs({ ...curr, sidebarOpen: false });
      if (!el || reduceMotion) {
        wasClosingSidebarRef.current = false;
        setClosingSidebar(false);
        return;
      }
      sidebarAnimRef.current?.pause();
      wasClosingSidebarRef.current = true;
      setClosingSidebar(true);
      const isDesktop = window.matchMedia("(min-width: 1024px)").matches;
      sidebarAnimRef.current = animate(
        el,
        isDesktop
          ? {
              width: [el.getBoundingClientRect().width, 0],
              opacity: [Number.parseFloat(getComputedStyle(el).opacity) || 1, 0],
              translateX: [0, -12],
              duration: 210,
              ease: "inOut(3)",
              onComplete: () => {
                wasClosingSidebarRef.current = false;
                setClosingSidebar(false);
              },
            }
          : {
              height: [el.getBoundingClientRect().height, 0],
              opacity: [Number.parseFloat(getComputedStyle(el).opacity) || 1, 0],
              duration: 210,
              ease: "inOut(3)",
              onComplete: () => {
                wasClosingSidebarRef.current = false;
                setClosingSidebar(false);
              },
            }
      );
    } else {
      sidebarAnimRef.current?.pause();
      setClosingSidebar(false);
      writePrefs({ ...curr, sidebarOpen: true });
    }
  };

  useEffect(() => {
    if (!sidebarOpen || !sidebarWrapRef.current) return;
    const el = sidebarWrapRef.current;
    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (reduceMotion) {
      el.style.width = "";
      el.style.height = "";
      el.style.opacity = "";
      el.style.transform = "";
      wasClosingSidebarRef.current = false;
      return;
    }
    if (!hasInteractedSidebarRef.current) {
      wasClosingSidebarRef.current = false;
      return;
    }

    sidebarAnimRef.current?.pause();
    const isDesktop = window.matchMedia("(min-width: 1024px)").matches;
    const fromMidClose = wasClosingSidebarRef.current;
    wasClosingSidebarRef.current = false;

    if (isDesktop) {
      const startW = fromMidClose ? el.getBoundingClientRect().width : 0;
      const startOp = fromMidClose
        ? Number.parseFloat(getComputedStyle(el).opacity) || 0
        : 0;
      sidebarAnimRef.current = animate(el, {
        width: [startW, 256],
        opacity: [startOp, 1],
        translateX: [-12, 0],
        duration: 220,
        ease: "out(3)",
        onComplete: () => {
          el.style.width = "";
          el.style.opacity = "";
          el.style.transform = "";
        },
      });
    } else {
      const fullH = el.scrollHeight;
      const startH = fromMidClose ? el.getBoundingClientRect().height : 0;
      const startOp = fromMidClose
        ? Number.parseFloat(getComputedStyle(el).opacity) || 0
        : 0;
      sidebarAnimRef.current = animate(el, {
        height: [startH, fullH],
        opacity: [startOp, 1],
        duration: 220,
        ease: "out(3)",
        onComplete: () => {
          el.style.height = "";
          el.style.opacity = "";
        },
      });
    }
  }, [sidebarOpen]);

  const showSidebarDom = sidebarOpen || closingSidebar;

  useEffect(() => {
    if (!data || loading || !resultsRef.current) return;
    const scope = createScope({
      root: resultsRef,
      mediaQueries: { reduceMotion: "(prefers-reduced-motion)" },
    }).add((self) => {
      if (self?.matches?.reduceMotion) return;
      const cards = resultsRef.current?.querySelectorAll(".game-card-anim");
      if (cards && cards.length > 0) {
        animate(cards, {
          opacity: [0, 1],
          translateY: [10, 0],
          delay: stagger(18),
          duration: 240,
          ease: "out(3)",
        });
      }
    });
    return () => scope.revert();
  }, [data, loading, viewMode, sortBy]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const isForced = refreshNonce !== lastForcedNonceRef.current;
    lastForcedNonceRef.current = refreshNonce;

    const load = async () => {
      // Serve immediately from browser localStorage cache unless user explicitly forced refresh
      if (!isForced) {
        const cached = readBrowserDiscoverCache(requestKey);
        if (cached) {
          if (active) {
            setResultState({
              key: requestKey,
              nonce: refreshNonce,
              data: cached,
              error: null,
              fromBrowserCache: true,
            });
          }
          return;
        }
      }

      try {
        const res = await fetch("/api/discover", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            filters,
            library,
            sortBy,
            page,
            pageSize: PAGE_SIZE,
          }),
          signal: controller.signal,
        });
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json?.error || `HTTP ${res.status}`);
        }
        const payload = json as DiscoverResponse;
        writeBrowserDiscoverCache(requestKey, payload);
        if (active) {
          setResultState({
            key: requestKey,
            nonce: refreshNonce,
            data: payload,
            error: null,
            fromBrowserCache: false,
          });
        }
      } catch (err) {
        if (!active || (err instanceof Error && err.name === "AbortError")) {
          return;
        }
        setResultState((prev) => ({
          key: requestKey,
          nonce: refreshNonce,
          data: prev.data,
          error: err instanceof Error ? err.message : "Failed to fetch picks",
          fromBrowserCache: false,
        }));
      }
    };

    void load();

    return () => {
      active = false;
      controller.abort();
    };
  }, [filters, library, sortBy, page, requestKey, refreshNonce]);

  const handleLibraryAction = (game: GameRecord, status: LibraryStatus) => {
    const existing = library.find((e) => e.gameId === game.id);
    if (existing && existing.status === status) return;
    const without = library.filter((e) => e.gameId !== game.id);
    writeLibrary([
      ...without,
      {
        gameId: game.id,
        canonicalGameId: game.canonicalGameId,
        title: game.title,
        status,
      },
    ]);
  };

  const handleRemoveLibrary = (gameId: number) => {
    writeLibrary(library.filter((e) => e.gameId !== gameId));
  };

  const handlePromptSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    updateFilters((f) => ({ ...f, prompt: promptDraft }));
  };

  const curatedNotesMap = useMemo(() => {
    const map = new Map<
      number,
      { pulledBy: string; fitSummary: string; caveat: string }
    >();
    for (const shelf of data?.shelves ?? []) {
      for (const p of shelf.picks) {
        map.set(p.game.id, {
          pulledBy: p.pulledBy,
          fitSummary: p.fitSummary,
          caveat: p.caveat,
        });
      }
    }
    return map;
  }, [data]);

  const selectedScores = useMemo(() => {
    if (!selectedGame || !data) return null;
    const fromBrowse = data.browseResults.find(
      (r) => r.game.id === selectedGame.id
    )?.scores;
    if (fromBrowse) return fromBrowse;
    for (const shelf of data.shelves) {
      const fromShelf = shelf.picks.find(
        (p) => p.game.id === selectedGame.id
      )?.scores;
      if (fromShelf) return fromShelf;
    }
    return null;
  }, [selectedGame, data]);

  const lovedCount = library.filter((l) => l.status === "loved").length;
  const libraryStatusMap = useMemo(
    () => new Map(library.map((e) => [e.gameId, e.status])),
    [library]
  );

  const trimmedPrompt = (filters.prompt ?? "").trim();

  const { visibleShelves, moreBrowseResults, sortedResults } = useMemo(() => {
    if (!data) {
      return {
        visibleShelves: [] as DiscoverResponse["shelves"],
        moreBrowseResults: [] as RankedGame[],
        sortedResults: [] as RankedGame[],
      };
    }

    const libKeys = new Set(library.map((l) => l.canonicalGameId));
    const libIds = new Set(library.map((l) => l.gameId));
    const hasSearchQuery = Boolean(trimmedPrompt);
    const shelfSeen = new Set<number>();
    const shelfCanonicals = new Set<string>();

    const nextShelves = data.shelves
      .map((shelf) => ({
        ...shelf,
        picks: shelf.picks.filter((p) => {
          if (
            libIds.has(p.game.id) ||
            libKeys.has(p.game.canonicalGameId) ||
            shelfSeen.has(p.game.id) ||
            shelfCanonicals.has(p.game.canonicalGameId)
          ) {
            return false;
          }
          shelfSeen.add(p.game.id);
          shelfCanonicals.add(p.game.canonicalGameId);
          return true;
        }),
      }))
      .filter((s) => s.picks.length > 0);

    const uniqueBrowseSeen = new Set<number>();
    const uniqueBrowseCanonicals = new Set<string>();
    const cleanBrowse = data.browseResults.filter((item) => {
      if (
        (!hasSearchQuery &&
          (libIds.has(item.game.id) || libKeys.has(item.game.canonicalGameId))) ||
        uniqueBrowseSeen.has(item.game.id) ||
        uniqueBrowseCanonicals.has(item.game.canonicalGameId)
      ) {
        return false;
      }
      uniqueBrowseSeen.add(item.game.id);
      uniqueBrowseCanonicals.add(item.game.canonicalGameId);
      return true;
    });

    const extraMatches = cleanBrowse.filter(
      (item) =>
        !shelfSeen.has(item.game.id) &&
        !shelfCanonicals.has(item.game.canonicalGameId)
    );

    return {
      visibleShelves: nextShelves,
      moreBrowseResults: extraMatches,
      sortedResults: cleanBrowse,
    };
  }, [data, library, trimmedPrompt]);

  const currentPage = data?.meta.page ?? page;
  const totalPages = data?.meta.totalPages ?? 1;
  const totalEligibleCount = data?.meta.totalEligible ?? 0;
  const browseTotalCount = data?.meta.browseTotal ?? totalEligibleCount;
  const rangeStart = browseTotalCount === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(currentPage * PAGE_SIZE, browseTotalCount);

  const goToPage = (nextPage: number) => {
    const clamped = Math.max(1, Math.min(totalPages, nextPage));
    if (clamped === page) return;
    setPage(clamped);
    scrollWorkspaceTop();
  };

  const listContainerClass =
    viewMode === "list"
      ? "flex flex-col gap-2.5"
      : viewMode === "detailed"
        ? "grid grid-cols-1 2xl:grid-cols-2 gap-3.5"
        : "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5";

  return (
    <div
      ref={workspaceRef}
      className="h-screen flex flex-col overflow-hidden bg-[#0e1014] text-[#edeff2]"
    >
      {/* Compact 56px Top Command Bar */}
      <header className="shrink-0 z-30 h-14 border-b border-[#252a34] bg-[#0e1014]/95 backdrop-blur-sm px-4 lg:px-6 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={toggleSidebar}
            aria-label={sidebarOpen ? "Hide filters sidebar" : "Show filters sidebar"}
            title={sidebarOpen ? "Hide filters" : "Show filters"}
            className="p-2 rounded bg-transparent hover:bg-[#1c2028] text-[#9ba3b0] hover:text-[#edeff2] inline-flex items-center justify-center transition-colors"
          >
            {sidebarOpen ? (
              <PanelLeftClose className="w-4 h-4" />
            ) : (
              <PanelLeftOpen className="w-4 h-4" />
            )}
          </button>

          <div className="flex items-center gap-2">
            <span className="w-2 h-5 rounded-xs bg-[#c94a43]" />
            <span className="text-sm font-semibold tracking-tight">
              SwitchNext
            </span>
          </div>
        </div>

        {/* Search Input + External Find Button */}
        <form
          onSubmit={handlePromptSubmit}
          className="flex-1 max-w-xl flex items-center gap-2"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#68707d] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={promptDraft}
              onChange={(e) => {
                const next = e.target.value;
                setPromptDraft(next);
                if (next === "" && filters.prompt) {
                  updateFilters((f) => ({ ...f, prompt: "" }));
                }
              }}
              placeholder="Search title, ID, acronym (BOTW), keywords, or ask... (⌘K)"
              className="w-full h-9 pl-9 pr-8 text-xs rounded bg-[#15181e] border border-[#252a34] text-[#edeff2] placeholder:text-[#68707d] focus:outline-none focus:border-[#c94a43] transition-colors"
            />
            {(promptDraft || filters.prompt) && (
              <button
                type="button"
                aria-label="Clear search"
                title="Clear search"
                onClick={() => {
                  setPromptDraft("");
                  updateFilters((f) => ({ ...f, prompt: "" }));
                }}
                className="p-1 rounded text-[#68707d] hover:text-[#edeff2] hover:bg-[#1c2028] absolute right-1.5 top-1/2 -translate-y-1/2 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <button
            type="submit"
            className="h-9 px-4 text-xs font-medium rounded bg-[#c94a43] hover:bg-[#b53e38] text-white shrink-0 transition-colors"
          >
            Find
          </button>
        </form>

        {/* Right Controls */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setLibraryOpen(true)}
            className="h-9 px-3 rounded bg-transparent hover:bg-[#1c2028] text-xs font-medium inline-flex items-center gap-2 transition-colors"
          >
            <BookMarked className="w-3.5 h-3.5 text-[#c94a43]" />
            <span className="hidden sm:inline">My Library</span>
            <span className="font-mono tabular-nums text-[11px] text-[#9ba3b0]">
              {library.length}
              {lovedCount > 0 ? ` (${lovedCount}♥)` : ""}
            </span>
          </button>

          <CurrencyCountrySelect
            value={countryCode}
            onChange={updateCountryCode}
          />
        </div>
      </header>

      {/* Main Workspace (Independent Sidebar + Main Scrollers on Desktop) */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row max-w-[1600px] w-full mx-auto overflow-y-auto lg:overflow-hidden">
        {/* Independent-Scrolling Filter Sidebar */}
        {showSidebarDom && (
          <div
            ref={sidebarWrapRef}
            className={`w-full lg:w-64 shrink-0 overflow-hidden lg:h-full ${
              closingSidebar ? "pointer-events-none" : ""
            }`}
          >
            <aside className="w-full lg:w-64 lg:h-full border-b lg:border-b-0 lg:border-r border-[#252a34] bg-[#0e1014]">
              <OverlayScrollArea
                className="lg:h-full"
                scrollClassName="p-4 space-y-5 text-xs"
              >
                {/* Hardware Console Selector */}
                <div className="space-y-2">
                  <div className="text-[11px] font-mono uppercase tracking-wider text-[#68707d]">
                    Console Hardware
                  </div>
                  <div className="grid grid-cols-2 gap-1 bg-[#15181e] rounded p-1 font-mono text-[11px]">
                    {(["switch1", "switch2"] as ConsoleTarget[]).map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() =>
                          updateFilters((f) => ({ ...f, consoleTarget: c }))
                        }
                        className={`py-1.5 rounded-xs transition-colors ${
                          filters.consoleTarget === c
                            ? "bg-[#c94a43] text-white font-medium"
                            : "text-[#9ba3b0] hover:text-[#edeff2]"
                        }`}
                      >
                        {c === "switch1" ? "Switch 1" : "Switch 2"}
                      </button>
                    ))}
                  </div>
                </div>

                <hr className="border-[#252a34]" />

                {/* Genres Multi-Select (expands inline downward when opened) */}
                <StyledMultiGenreSelect
                  label="Genres"
                  options={
                    data?.meta.availableGenres &&
                    data.meta.availableGenres.length > 0
                      ? data.meta.availableGenres
                      : DEFAULT_GENRES
                  }
                  selected={
                    filters.genres && filters.genres.length > 0
                      ? filters.genres
                      : filters.genre
                        ? [filters.genre]
                        : []
                  }
                  onChange={(nextGenres) =>
                    updateFilters((f) => ({
                      ...f,
                      genres: nextGenres,
                      genre: nextGenres[0] ?? null,
                    }))
                  }
                />

                <hr className="border-[#252a34]" />

              {/* Quality */}
              <div className="space-y-2.5">
                <div className="text-[11px] font-mono uppercase tracking-wider text-[#68707d]">
                  Quality
                </div>
                <StyledCheckbox
                  label="Hide AI games"
                  checked={filters.hideSlop}
                  onChange={(v) => updateFilters((f) => ({ ...f, hideSlop: v }))}
                />
              <StyledSelect
                label="Release Type"
                value={filters.originFilter}
                onChange={(v) =>
                  updateFilters((f) => ({
                    ...f,
                    originFilter: v as DiscoverFilters["originFilter"],
                  }))
                }
                options={[
                  {
                    value: "modern_and_remasters",
                    label: "Modern & Remasters",
                  },
                  {
                    value: "originals_only",
                    label: "Switch Originals Only",
                  },
                  {
                    value: "remasters_only",
                    label: "Ports & Remasters Only",
                  },
                  {
                    value: "retro_only",
                    label: "Retro & Classic Reissues",
                  },
                  { value: "all", label: "All Releases (Include Retro)" },
                ]}
              />
              <StyledSelect
                label="Production Scale"
                value={filters.scaleFilter}
                onChange={(v) =>
                  updateFilters((f) => ({
                    ...f,
                    scaleFilter: v as DiscoverFilters["scaleFilter"],
                  }))
                }
                options={[
                  { value: "any", label: "Any Scale (AAA + Indie)" },
                  { value: "aaa_only", label: "AAA Blockbusters Only" },
                  { value: "aa_only", label: "AA / Mid-Tier Studios" },
                  { value: "aaa_aa", label: "AAA & AA Combined" },
                  { value: "indie_gems", label: "Indie Craft Only" },
                ]}
              />
            </div>

            <hr className="border-[#252a34]" />

            {/* Region & Language */}
            <div className="space-y-2.5">
              <div className="text-[11px] font-mono uppercase tracking-wider text-[#68707d]">
                Region & Language
              </div>
              <StyledSelect
                value={filters.regionFilter}
                onChange={(v) =>
                  updateFilters((f) => ({
                    ...f,
                    regionFilter: v as DiscoverFilters["regionFilter"],
                  }))
                }
                options={[
                  { value: "ALL", label: "All Regions (Global)" },
                  { value: "US_EU", label: "Western eShop (US + EU)" },
                  { value: "US", label: "US eShop / Retail" },
                  { value: "EU", label: "EU eShop" },
                  { value: "JP", label: "JP eShop" },
                  { value: "JP_EXCLUSIVE", label: "JP-Exclusive Only" },
                ]}
              />
              <StyledCheckbox
                label="English Supported"
                checked={filters.requireEnglish}
                onChange={(v) =>
                  updateFilters((f) => ({ ...f, requireEnglish: v }))
                }
              />
            </div>

            <hr className="border-[#252a34]" />

            {/* Buy-Smart & Format */}
            <div className="space-y-2.5">
              <div className="text-[11px] font-mono uppercase tracking-wider text-[#68707d]">
                Buy-Smart Filters
              </div>
              <StyledSelect
                value={filters.formatFilter}
                onChange={(v) =>
                  updateFilters((f) => ({
                    ...f,
                    formatFilter: v as DiscoverFilters["formatFilter"],
                  }))
                }
                options={[
                  { value: "any", label: "Any Format" },
                  { value: "physical", label: "Has Physical Cartridge" },
                  { value: "physical_only", label: "Physical Cartridge Only" },
                  { value: "digital", label: "Active Digital eShop" },
                  { value: "nso", label: "Nintendo Switch Online" },
                  { value: "delisted", label: "Delisted / Unavailable" },
                ]}
              />
              <StyledCheckbox
                label="Has Free Demo"
                checked={filters.requireDemo}
                onChange={(v) =>
                  updateFilters((f) => ({ ...f, requireDemo: v }))
                }
              />
              <StyledCheckbox
                label="Hide Cloud Versions"
                checked={filters.hideCloud}
                onChange={(v) => updateFilters((f) => ({ ...f, hideCloud: v }))}
              />
              <StyledCheckbox
                label="Exclude Owned Series"
                checked={filters.excludeSameFranchise}
                onChange={(v) =>
                  updateFilters((f) => ({ ...f, excludeSameFranchise: v }))
                }
              />
              <StyledCheckbox
                label="Co-op / Multiplayer"
                checked={filters.coopOnly}
                onChange={(v) => updateFilters((f) => ({ ...f, coopOnly: v }))}
              />
            </div>

            <hr className="border-[#252a34]" />

            {/* Price, Playtime & Score */}
            <div className="space-y-3">
              <div className="text-[11px] font-mono uppercase tracking-wider text-[#68707d]">
                Budget, Playtime & Score
              </div>
              <StyledCheckbox
                label="On Sale Only"
                checked={filters.onSaleOnly}
                onChange={(v) => updateFilters((f) => ({ ...f, onSaleOnly: v }))}
              />
              <StyledNumberInput
                label="Max Price (USD)"
                value={filters.maxPriceUsd}
                prefix="$"
                min={5}
                max={100}
                step={5}
                placeholder="Any"
                onChange={(v) =>
                  updateFilters((f) => ({ ...f, maxPriceUsd: v }))
                }
              />
              <StyledNumberInput
                label="Max Playtime"
                value={filters.maxHours}
                suffix="h"
                min={5}
                max={120}
                step={5}
                placeholder="Any"
                onChange={(v) => updateFilters((f) => ({ ...f, maxHours: v }))}
              />
              <StyledNumberInput
                label="Min Quality Score"
                value={filters.minScore}
                min={50}
                max={95}
                step={5}
                placeholder="Any"
                onChange={(v) => updateFilters((f) => ({ ...f, minScore: v }))}
              />
              <button
                type="button"
                onClick={() => {
                  setPromptDraft("");
                  setPage(1);
                  writePrefs({
                    filters: DEFAULT_FILTERS,
                    sidebarOpen,
                    viewMode,
                    sortBy: "recommended",
                    countryCode,
                  });
                }}
                className="w-full mt-2 py-2 rounded border border-[#252a34] bg-[#15181e] hover:border-[#3c4454] text-[#9ba3b0] hover:text-[#edeff2] transition-colors"
              >
                Reset All Filters
              </button>
            </div>
              </OverlayScrollArea>
            </aside>
          </div>
        )}

        {/* Main Discovery Canvas */}
        <div ref={mainScrollWrapRef} className="flex-1 min-w-0 lg:h-full">
          <OverlayScrollArea
            className="lg:h-full"
            scrollClassName="p-4 lg:p-6 space-y-6"
          >
        <main className="space-y-6">
          {/* Discovery Mode Pills Bar (divided cleanly in 2 rows away from right controls) */}
          <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-3 pb-3 border-b border-[#252a34]">
            <div className="flex flex-col gap-1.5 min-w-0">
              {[MODES.slice(0, 6), MODES.slice(6)].map((rowModes, rowIdx) => (
                <div key={rowIdx} className="flex flex-wrap items-center gap-1.5">
                  {rowModes.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        if (m.id === "all") {
                          updateFilters((f) => ({
                            ...DEFAULT_FILTERS,
                            consoleTarget: f.consoleTarget,
                            prompt: f.prompt,
                            mode: "all",
                            hideSlop: false,
                            hideCloud: false,
                            originFilter: "all",
                          }));
                        } else {
                          updateFilters((f) => ({
                            ...f,
                            mode: m.id,
                            hideSlop: f.mode === "all" ? true : f.hideSlop,
                            hideCloud: f.mode === "all" ? true : f.hideCloud,
                            originFilter:
                              f.mode === "all"
                                ? "modern_and_remasters"
                                : f.originFilter,
                            consoleTarget:
                              m.id === "switch2_picks"
                                ? "switch2"
                                : f.mode === "switch2_picks"
                                  ? "switch1"
                                  : f.consoleTarget,
                            maxHours: m.id === "short_picks" ? 20 : null,
                            minScore: m.id === "top_rated" ? 80 : null,
                            onSaleOnly: m.id === "on_sale",
                            coopOnly: m.id === "coop_party",
                            requireDemo: m.id === "free_demos",
                            formatFilter:
                              m.id === "physical_editions" ? "physical" : "any",
                            regionFilter:
                              m.id === "import_exclusives" ? "JP_EXCLUSIVE" : "ALL",
                          }));
                        }
                      }}
                      className={`px-3 py-1.5 text-xs rounded border transition-colors ${
                        filters.mode === m.id
                          ? "bg-[#c94a43] border-[#c94a43] text-white font-medium"
                          : "bg-[#15181e] border-[#252a34] text-[#9ba3b0] hover:text-[#edeff2]"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <StyledSelect
                value={sortBy}
                className="w-40"
                onChange={(v) => updateSortBy(v as SortOrder)}
                options={[
                  { value: "recommended", label: "Sort: Recommended" },
                  { value: "top_rated", label: "Sort: Highest Rated" },
                  { value: "hidden_gems", label: "Sort: Hidden Gems" },
                  { value: "lowest_price", label: "Sort: Lowest Price" },
                  { value: "biggest_discount", label: "Sort: Biggest Sale" },
                  { value: "shortest", label: "Sort: Shortest Story" },
                  { value: "newest", label: "Sort: Newest Release" },
                ]}
              />

              {/* Tile / List / Detailed Switcher */}
              <div
                role="group"
                aria-label="Layout view mode"
                className="inline-flex items-center bg-[#15181e] rounded p-0.5 text-xs"
              >
                {(
                  [
                    { id: "tile", label: "Tile", Icon: LayoutGrid },
                    { id: "list", label: "List", Icon: List },
                    { id: "detailed", label: "Detailed", Icon: Rows3 },
                  ] as const
                ).map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => updateViewMode(id)}
                    title={`${label} view`}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xs transition-colors ${
                      viewMode === id
                        ? "bg-[#252a34] text-[#edeff2] font-medium"
                        : "text-[#68707d] hover:text-[#9ba3b0]"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{label}</span>
                  </button>
                ))}
              </div>

              {data && (
                <div className="flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-[#68707d]">
                  <span>{data.meta.totalEligible} matched</span>
                  <button
                    type="button"
                    onClick={() => setRefreshNonce((n) => n + 1)}
                    title="Refresh live recommendations"
                    aria-label="Refresh live recommendations"
                    className="p-1.5 rounded bg-transparent hover:bg-[#1c2028] text-[#9ba3b0] hover:text-[#edeff2] transition-colors"
                  >
                    <RefreshCw className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>
          </div>

          <OnboardingQuiz
            visible={isMounted && library.length === 0 && !quizDismissed}
            onStartNow={() => setLibraryOpen(true)}
            onDismiss={() => setQuizDismissed(true)}
          />

          {/* Borderless Search Keyword & Match Count */}
          {isMounted && Boolean(trimmedPrompt) && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  setPromptDraft("");
                  updateFilters((f) => ({ ...f, prompt: "" }));
                }}
                className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-transparent hover:bg-[#1c2028] text-[#edeff2] transition-colors"
              >
                <span>Search: &ldquo;{trimmedPrompt}&rdquo;</span>
                <X className="w-3 h-3 text-[#68707d]" />
              </button>

              {data && !loading && (
                <span className="font-mono tabular-nums text-[#68707d]">
                  {browseTotalCount} {browseTotalCount === 1 ? "match" : "matches"}
                </span>
              )}
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded border border-[#c94a43]/50 bg-[#c94a43]/10 text-xs text-[#edeff2]">
              {errorMsg}
            </div>
          )}

          {loading ? (
            <DiscoverySkeleton viewMode={viewMode} />
          ) : data && sortedResults.length === 0 ? (
            <div className="py-16 text-center space-y-2 border border-dashed border-[#252a34] rounded-md">
              <Filter className="w-5 h-5 mx-auto text-[#68707d]" />
              <p className="text-sm text-[#edeff2]">
                No games match this exact filter combination.
              </p>
              <p className="text-xs text-[#68707d]">
                Try clearing Region, Max Price, or Switch Originals Only.
              </p>
            </div>
          ) : (
            data && (
              <div ref={resultsRef} className="space-y-8">
                {visibleShelves.length > 0 &&
                filters.mode !== "all" &&
                currentPage === 1 &&
                sortBy === "recommended" ? (
                  <>
                    {/* Curated Carousels */}
                    {visibleShelves.map((shelf) => (
                      <ShelfCarousel
                        key={shelf.name}
                        title={shelf.name}
                        subtitle={shelf.subtitle}
                        picks={shelf.picks}
                        countryCode={countryCode}
                        fxRates={fxRates}
                        onSelect={setSelectedGame}
                        onLibraryAction={handleLibraryAction}
                      />
                    ))}

                    {/* Deduplicated Paginated Catalog */}
                    {moreBrowseResults.length > 0 && (
                      <section className="space-y-3 pt-2 border-t border-[#252a34]">
                        <div className="flex items-baseline justify-between gap-2">
                          <div>
                            <h2 className="text-[15px] font-semibold tracking-tight text-[#edeff2]">
                              {visibleShelves.length > 0
                                ? `More Ranked Matches (${moreBrowseResults.length} on page)`
                                : `Ranked Matches (${rangeStart}–${rangeEnd} of ${totalEligibleCount})`}
                            </h2>
                            <p className="text-xs text-[#68707d]">
                              Showing 48 per page across verified scores, taste fit, and catalog diversity
                            </p>
                          </div>
                        </div>
                        <div className={listContainerClass}>
                          {moreBrowseResults.map((item) => (
                            <GameCard
                              key={item.game.id}
                              game={item.game}
                              scores={item.scores}
                              pulledBy={curatedNotesMap.get(item.game.id)?.pulledBy}
                              libraryStatus={libraryStatusMap.get(item.game.id)}
                              viewMode={viewMode}
                              countryCode={countryCode}
                              fxRates={fxRates}
                              onSelect={setSelectedGame}
                              onLibraryAction={handleLibraryAction}
                            />
                          ))}
                        </div>
                      </section>
                    )}
                  </>
                ) : (
                  <section className="space-y-3">
                    <div>
                      <h2 className="text-[15px] font-semibold tracking-tight text-[#edeff2]">
                        {trimmedPrompt
                          ? `Search Results for "${trimmedPrompt}" (${rangeStart}–${rangeEnd} of ${browseTotalCount})`
                          : filters.mode === "all"
                            ? `All Games (${rangeStart}–${rangeEnd} of ${browseTotalCount})`
                            : `Matching Games (${rangeStart}–${rangeEnd} of ${browseTotalCount})`}
                      </h2>
                      <p className="text-xs text-[#68707d]">
                        {trimmedPrompt
                          ? "Matched across titles, keywords, genres, acronyms, and eShop/game IDs"
                          : filters.mode === "all"
                            ? "Browsing the full catalog from Neon Postgres, 48 titles per page"
                            : `Sorted page ${currentPage} of ${totalPages} across all matched games`}
                      </p>
                    </div>
                    <div className={listContainerClass}>
                      {sortedResults.map((item) => (
                        <GameCard
                          key={item.game.id}
                          game={item.game}
                          scores={item.scores}
                          pulledBy={curatedNotesMap.get(item.game.id)?.pulledBy}
                          fitSummary={
                            curatedNotesMap.get(item.game.id)?.fitSummary
                          }
                          caveat={curatedNotesMap.get(item.game.id)?.caveat}
                          libraryStatus={libraryStatusMap.get(item.game.id)}
                          viewMode={viewMode}
                          countryCode={countryCode}
                          fxRates={fxRates}
                          onSelect={setSelectedGame}
                          onLibraryAction={handleLibraryAction}
                        />
                      ))}
                    </div>
                  </section>
                )}

                {/* Pagination Bar (48 per page) */}
                {totalPages > 1 && (
                  <nav
                    aria-label="Catalog pagination"
                    className="pt-4 border-t border-[#252a34] flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <span className="font-mono tabular-nums text-[11px] text-[#68707d]">
                      Showing {rangeStart}–{rangeEnd} of {browseTotalCount} | Page{" "}
                      {currentPage} of {totalPages}
                    </span>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => goToPage(currentPage - 1)}
                        disabled={currentPage <= 1}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#252a34] bg-[#15181e] hover:border-[#3c4454] text-[#edeff2] disabled:opacity-40 disabled:pointer-events-none transition-colors"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" /> Prev
                      </button>

                      {buildPageList(currentPage, totalPages).map((entry, idx) =>
                        entry === "ellipsis" ? (
                          <span
                            key={`e-${idx}`}
                            className="px-2 text-[#68707d] select-none"
                          >
                            …
                          </span>
                        ) : (
                          <button
                            key={entry}
                            type="button"
                            onClick={() => goToPage(entry)}
                            className={`min-w-8 px-2.5 py-1.5 rounded border font-mono tabular-nums transition-colors ${
                              entry === currentPage
                                ? "bg-[#c94a43] border-[#c94a43] text-white font-medium"
                                : "border-[#252a34] bg-[#15181e] hover:border-[#3c4454] text-[#9ba3b0] hover:text-[#edeff2]"
                            }`}
                          >
                            {entry}
                          </button>
                        )
                      )}

                      <button
                        type="button"
                        onClick={() => goToPage(currentPage + 1)}
                        disabled={currentPage >= totalPages}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#252a34] bg-[#15181e] hover:border-[#3c4454] text-[#edeff2] disabled:opacity-40 disabled:pointer-events-none transition-colors"
                      >
                        Next <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </nav>
                )}
              </div>
            )
          )}
          </main>
          </OverlayScrollArea>
        </div>
      </div>

      {/* Slide-over Drawers */}
      <DecisionDossier
        game={selectedGame}
        scores={selectedScores}
        curatedNote={selectedGame ? curatedNotesMap.get(selectedGame.id) : null}
        countryCode={countryCode}
        fxRates={fxRates}
        onClose={() => setSelectedGame(null)}
        onLibraryAction={handleLibraryAction}
      />

      <LibraryDrawer
        open={libraryOpen}
        library={library}
        onClose={() => setLibraryOpen(false)}
        onSetStatus={handleLibraryAction}
        onRemove={handleRemoveLibrary}
        onImport={(entries) => writeLibrary(entries)}
      />
    </div>
  );
}
