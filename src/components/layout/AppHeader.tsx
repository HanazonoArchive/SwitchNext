"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import {
  BookMarked,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  X,
} from "lucide-react";
import { buildBrowseUrl } from "@/lib/navigation/browseParams";
import { DEFAULT_FILTERS } from "@/lib/storage/catalogConstants";
import { CurrencyCountrySelect } from "../controls/CurrencyCountrySelect";

export type AppNavTab = "home" | "browse" | "deals" | "switch2" | "library" | "game";

const NAV_ITEMS: Array<{
  id: Exclude<AppNavTab, "library" | "game">;
  label: string;
  href: string;
}> = [
  { id: "home", label: "For You", href: "/" },
  { id: "browse", label: "Browse", href: "/browse" },
  { id: "deals", label: "Deals", href: "/browse?mode=on_sale" },
  { id: "switch2", label: "Switch 2", href: "/browse?console=switch2" },
];

function HeaderSearchForm({
  inputRef,
  initialPrompt,
  onSubmitSearch,
  onClearSearch,
}: {
  inputRef: RefObject<HTMLInputElement | null>;
  initialPrompt: string;
  onSubmitSearch?: (nextQuery: string) => void;
  onClearSearch?: () => void;
}) {
  const router = useRouter();
  const [promptDraft, setPromptDraft] = useState(initialPrompt);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = promptDraft.trim();
    if (onSubmitSearch) {
      onSubmitSearch(cleaned);
      return;
    }
    router.push(
      buildBrowseUrl({
        filters: { ...DEFAULT_FILTERS, prompt: cleaned },
        sortBy: "recommended",
        page: 1,
      })
    );
  };

  const handleClear = () => {
    setPromptDraft("");
    if (onClearSearch) {
      onClearSearch();
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="flex-1 max-w-lg flex items-center gap-2"
    >
      <div className="relative flex-1">
        <Search className="w-4 h-4 text-[#68707d] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          ref={inputRef}
          type="text"
          maxLength={240}
          value={promptDraft}
          onChange={(e) => {
            const next = e.target.value;
            setPromptDraft(next);
            if (next === "" && initialPrompt && onClearSearch) {
              onClearSearch();
            }
          }}
          placeholder="Search games or ask what to play..."
          className="w-full h-9 pl-9 pr-8 text-xs rounded bg-[#15181e] border border-[#252a34] text-[#edeff2] placeholder:text-[#68707d] focus:outline-none focus:border-[#c94a43] transition-colors"
        />
        {(promptDraft || initialPrompt) && (
          <button
            type="button"
            aria-label="Clear search"
            title="Clear search"
            onClick={handleClear}
            className="p-1 rounded text-[#68707d] hover:text-[#edeff2] hover:bg-[#1c2028] absolute right-1.5 top-1/2 -translate-y-1/2 transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      <button
        type="submit"
        className="h-9 px-3.5 text-xs font-medium rounded bg-[#c94a43] hover:bg-[#b53e38] text-white shrink-0 transition-colors"
      >
        Find
      </button>
    </form>
  );
}

export function AppHeader({
  activeTab = "home",
  showSidebarToggle = false,
  sidebarOpen = false,
  onToggleSidebar,
  searchInputRef,
  activePrompt = "",
  onSubmitSearch,
  onClearSearch,
  libraryCount,
  lovedCount,
  countryCode,
  onChangeCountryCode,
}: {
  activeTab?: AppNavTab;
  showSidebarToggle?: boolean;
  sidebarOpen?: boolean;
  onToggleSidebar?: () => void;
  searchInputRef?: RefObject<HTMLInputElement | null>;
  activePrompt?: string;
  onSubmitSearch?: (nextQuery: string) => void;
  onClearSearch?: () => void;
  libraryCount: number;
  lovedCount: number;
  countryCode: string;
  onChangeCountryCode: (countryCode: string) => void;
}) {
  const internalRef = useRef<HTMLInputElement>(null);
  const inputRef = searchInputRef ?? internalRef;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [inputRef]);

  return (
    <header className="shrink-0 z-30 border-b border-[#252a34] bg-[#0e1014]/95 backdrop-blur-sm px-4 lg:px-6">
      <div className="h-14 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 shrink-0">
          {showSidebarToggle && onToggleSidebar && (
            <button
              type="button"
              onClick={onToggleSidebar}
              aria-label={
                sidebarOpen ? "Hide filters sidebar" : "Show filters sidebar"
              }
              title={sidebarOpen ? "Hide filters" : "Show filters"}
              className="p-2 rounded bg-transparent hover:bg-[#1c2028] text-[#9ba3b0] hover:text-[#edeff2] inline-flex items-center justify-center transition-colors"
            >
              {sidebarOpen ? (
                <PanelLeftClose className="w-4 h-4" />
              ) : (
                <PanelLeftOpen className="w-4 h-4" />
              )}
            </button>
          )}

          <Link
            href="/"
            className="flex items-center gap-2 hover:opacity-90 transition-opacity"
          >
            <span className="w-2 h-5 rounded-xs bg-[#c94a43]" />
            <span className="text-sm font-semibold tracking-tight text-[#edeff2]">
              SwitchNext
            </span>
          </Link>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-1 ml-2 pl-2 border-l border-[#252a34]"
          >
            {NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <Link
                  key={item.id}
                  href={item.href}
                  className={`px-2.5 py-1.5 rounded text-xs transition-colors ${
                    isActive
                      ? "bg-[#1c2028] text-[#edeff2] font-medium"
                      : "text-[#9ba3b0] hover:text-[#edeff2] hover:bg-[#15181e]"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <HeaderSearchForm
          key={activePrompt}
          inputRef={inputRef}
          initialPrompt={activePrompt}
          onSubmitSearch={onSubmitSearch}
          onClearSearch={onClearSearch}
        />

        <div className="flex items-center gap-1 shrink-0">
          <Link
            href="/library"
            className={`h-9 px-3 rounded text-xs font-medium inline-flex items-center gap-2 transition-colors ${
              activeTab === "library"
                ? "bg-[#1c2028] text-[#edeff2]"
                : "bg-transparent hover:bg-[#1c2028] text-[#edeff2]"
            }`}
          >
            <BookMarked className="w-3.5 h-3.5 text-[#c94a43]" />
            <span className="hidden sm:inline">My Library</span>
            <span className="font-mono tabular-nums text-[11px] text-[#9ba3b0]">
              {libraryCount}
              {lovedCount > 0 ? ` (${lovedCount}♥)` : ""}
            </span>
          </Link>

          <CurrencyCountrySelect
            value={countryCode}
            onChange={onChangeCountryCode}
          />
        </div>
      </div>

      {/* Mobile compact navigation strip */}
      <nav
        aria-label="Mobile navigation"
        className="flex md:hidden items-center gap-1 pb-2 overflow-x-auto"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <Link
              key={item.id}
              href={item.href}
              className={`px-2.5 py-1 rounded text-[11.5px] shrink-0 transition-colors ${
                isActive
                  ? "bg-[#1c2028] text-[#edeff2] font-medium"
                  : "text-[#9ba3b0] hover:text-[#edeff2] hover:bg-[#15181e]"
              }`}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
