"use client";

import type { FormEvent, RefObject } from "react";
import {
  BookMarked,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  X,
} from "lucide-react";
import { CurrencyCountrySelect } from "../controls/CurrencyCountrySelect";

export function AppHeader({
  sidebarOpen,
  onToggleSidebar,
  searchInputRef,
  promptDraft,
  activePrompt,
  onPromptDraftChange,
  onClearPrompt,
  onSubmitPrompt,
  libraryCount,
  lovedCount,
  onOpenLibrary,
  countryCode,
  onChangeCountryCode,
}: {
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  searchInputRef: RefObject<HTMLInputElement | null>;
  promptDraft: string;
  activePrompt: string;
  onPromptDraftChange: (next: string) => void;
  onClearPrompt: () => void;
  onSubmitPrompt: (e: FormEvent) => void;
  libraryCount: number;
  lovedCount: number;
  onOpenLibrary: () => void;
  countryCode: string;
  onChangeCountryCode: (countryCode: string) => void;
}) {
  return (
    <header className="shrink-0 z-30 h-14 border-b border-[#252a34] bg-[#0e1014]/95 backdrop-blur-sm px-4 lg:px-6 flex items-center justify-between gap-3">
      <div className="flex items-center gap-3 shrink-0">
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

        <div className="flex items-center gap-2">
          <span className="w-2 h-5 rounded-xs bg-[#c94a43]" />
          <span className="text-sm font-semibold tracking-tight">
            SwitchNext
          </span>
        </div>
      </div>

      <form
        onSubmit={onSubmitPrompt}
        className="flex-1 max-w-xl flex items-center gap-2"
      >
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#68707d] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            ref={searchInputRef}
            type="text"
            maxLength={240}
            value={promptDraft}
            onChange={(e) => onPromptDraftChange(e.target.value)}
            placeholder="Search title, ID, acronym (BOTW), keywords, or ask... (⌘K)"
            className="w-full h-9 pl-9 pr-8 text-xs rounded bg-[#15181e] border border-[#252a34] text-[#edeff2] placeholder:text-[#68707d] focus:outline-none focus:border-[#c94a43] transition-colors"
          />
          {(promptDraft || activePrompt) && (
            <button
              type="button"
              aria-label="Clear search"
              title="Clear search"
              onClick={onClearPrompt}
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

      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={onOpenLibrary}
          className="h-9 px-3 rounded bg-transparent hover:bg-[#1c2028] text-xs font-medium inline-flex items-center gap-2 transition-colors"
        >
          <BookMarked className="w-3.5 h-3.5 text-[#c94a43]" />
          <span className="hidden sm:inline">My Library</span>
          <span className="font-mono tabular-nums text-[11px] text-[#9ba3b0]">
            {libraryCount}
            {lovedCount > 0 ? ` (${lovedCount}♥)` : ""}
          </span>
        </button>

        <CurrencyCountrySelect
          value={countryCode}
          onChange={onChangeCountryCode}
        />
      </div>
    </header>
  );
}
