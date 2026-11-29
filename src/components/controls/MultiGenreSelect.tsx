"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";

function haveSameSelection(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((item) => setA.has(item));
}

export function StyledMultiGenreSelect({
  label,
  options,
  selected,
  onChange,
}: {
  label?: string;
  options: string[];
  selected: string[];
  onChange: (next: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [draftSelected, setDraftSelected] = useState<string[]>(selected);
  const containerRef = useRef<HTMLDivElement>(null);

  const commitDraftAndClose = useCallback(
    (nextSelection: string[]) => {
      setOpen(false);
      setSearch("");
      if (!haveSameSelection(selected, nextSelection)) {
        onChange(nextSelection);
      }
    },
    [onChange, selected]
  );

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        commitDraftAndClose(draftSelected);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        commitDraftAndClose(draftSelected);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, draftSelected, commitDraftAndClose]);

  const query = search.trim().toLowerCase();
  const filteredOptions = query
    ? options.filter((opt) => opt.toLowerCase().includes(query))
    : options;

  const toggleDraftOption = (opt: string) => {
    setDraftSelected((prev) =>
      prev.includes(opt) ? prev.filter((x) => x !== opt) : [...prev, opt]
    );
  };

  const activeList = open ? draftSelected : selected;
  const summaryText =
    activeList.length === 0
      ? "All Genres"
      : activeList.length === 1
        ? activeList[0]
        : activeList.length === 2
          ? `${activeList[0]}, ${activeList[1]}`
          : `${activeList[0]}, ${activeList[1]} +${activeList.length - 2}`;

  const handleToggleTrigger = () => {
    if (open) {
      commitDraftAndClose(draftSelected);
    } else {
      setDraftSelected(selected);
      setSearch("");
      setOpen(true);
    }
  };

  return (
    <div ref={containerRef} className={`relative ${label ? "space-y-1.5" : ""}`}>
      {label && (
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-mono uppercase tracking-wider text-[#68707d]">
            {label}
          </span>
          {selected.length > 0 && !open && (
            <button
              type="button"
              onClick={() => onChange([])}
              className="text-[10px] font-mono text-[#68707d] hover:text-[#edeff2] bg-transparent border-0 transition-colors"
            >
              Clear ({selected.length})
            </button>
          )}
        </div>
      )}

      <button
        type="button"
        onClick={handleToggleTrigger}
        aria-expanded={open}
        className="w-full flex items-center justify-between gap-2 pl-2.5 pr-2.5 py-1.5 text-xs rounded bg-[#15181e] border border-[#252a34] hover:border-[#3c4454] focus:border-[#c94a43] focus:outline-none text-[#edeff2] transition-colors text-left"
      >
        <span className="truncate">{summaryText}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-[#68707d] shrink-0 transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <div className="mt-1.5 rounded bg-[#15181e] border border-[#252a34] overflow-hidden">
          <div className="relative p-1.5 border-b border-[#252a34]">
            <Search className="w-3.5 h-3.5 text-[#68707d] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search genres..."
              className="w-full h-7 pl-7 pr-7 text-[11px] rounded bg-[#0e1014] border border-[#252a34] text-[#edeff2] placeholder:text-[#68707d] focus:outline-none focus:border-[#c94a43]"
            />
            {search && (
              <button
                type="button"
                aria-label="Clear genre search"
                onClick={() => setSearch("")}
                className="p-0.5 rounded bg-transparent border-0 hover:bg-[#1c2028] text-[#68707d] hover:text-[#edeff2] absolute right-2.5 top-1/2 -translate-y-1/2 transition-colors"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="max-h-60 overflow-y-auto overlay-scroll-host p-1.5 space-y-0.5">
            {filteredOptions.length === 0 ? (
              <p className="py-3 text-center text-[11px] text-[#68707d]">
                No matching genres
              </p>
            ) : (
              filteredOptions.map((opt) => {
                const isChecked = draftSelected.includes(opt);
                return (
                  <button
                    key={opt}
                    type="button"
                    role="checkbox"
                    aria-checked={isChecked}
                    onClick={() => toggleDraftOption(opt)}
                    className="w-full flex items-center justify-between gap-2 px-2 py-1 rounded hover:bg-[#1c2028] cursor-pointer text-[11px] text-[#9ba3b0] hover:text-[#edeff2] select-none transition-colors text-left"
                  >
                    <span className="truncate">{opt}</span>
                    <span
                      className={`w-3.5 h-3.5 rounded-[3px] border flex items-center justify-center shrink-0 transition-colors ${
                        isChecked
                          ? "bg-[#c94a43] border-[#c94a43] text-white"
                          : "bg-[#0e1014] border-[#323947] text-transparent"
                      }`}
                    >
                      <Check className="w-2.5 h-2.5 stroke-[2.5]" />
                    </span>
                  </button>
                );
              })
            )}
          </div>

          <div className="px-2 py-1.5 border-t border-[#252a34] bg-[#0e1014]/70 flex items-center justify-between gap-2 text-[11px]">
            <button
              type="button"
              onClick={() => setDraftSelected([])}
              disabled={draftSelected.length === 0}
              className="px-1.5 py-0.5 rounded bg-transparent border-0 text-[#68707d] hover:text-[#edeff2] disabled:opacity-40 disabled:pointer-events-none transition-colors"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => commitDraftAndClose(draftSelected)}
              className="px-3 py-1 rounded bg-[#c94a43] hover:bg-[#b53e38] text-white font-medium transition-colors"
            >
              Done{draftSelected.length > 0 ? ` (${draftSelected.length})` : ""}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
