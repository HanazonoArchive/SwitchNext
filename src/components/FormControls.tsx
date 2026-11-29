"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Minus, Plus, Search, X } from "lucide-react";
import { ESHOP_COUNTRIES, getEshopCountry } from "@/lib/currency";

interface SelectOption {
  value: string;
  label: string;
}

export function StyledSelect({
  label,
  value,
  options,
  onChange,
  className = "",
}: {
  label?: string;
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <div className={label ? `space-y-1 ${className}` : className}>
      {label && <span className="block text-[11px] text-[#68707d]">{label}</span>}
      <div className="relative">
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full appearance-none pl-2.5 pr-8 py-1.5 text-xs rounded bg-[#15181e] border border-[#252a34] hover:border-[#3c4454] focus:border-[#c94a43] focus:outline-none text-[#edeff2] cursor-pointer transition-colors"
        >
          {options.map((opt) => (
            <option
              key={opt.value}
              value={opt.value}
              className="bg-[#15181e] text-[#edeff2]"
            >
              {opt.label}
            </option>
          ))}
        </select>
        <ChevronDown className="w-3.5 h-3.5 text-[#68707d] pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
      </div>
    </div>
  );
}

export function StyledCheckbox({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="group flex items-center justify-between gap-2.5 cursor-pointer select-none py-0.5 text-xs text-[#9ba3b0] hover:text-[#edeff2] transition-colors">
      <span>{label}</span>
      <span className="relative inline-flex items-center justify-center shrink-0">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          className="sr-only"
        />
        <span
          className={`w-4 h-4 rounded-[4px] border flex items-center justify-center transition-colors ${
            checked
              ? "bg-[#c94a43] border-[#c94a43] text-white"
              : "bg-[#15181e] border-[#323947] group-hover:border-[#4b5569] text-transparent"
          }`}
        >
          <Check className="w-3 h-3 stroke-[2.5]" />
        </span>
      </span>
    </label>
  );
}

export function StyledNumberInput({
  label,
  value,
  placeholder,
  min = 0,
  max = 500,
  step = 5,
  prefix,
  suffix,
  onChange,
}: {
  label: string;
  value: number | null;
  placeholder?: string;
  min?: number;
  max?: number;
  step?: number;
  prefix?: string;
  suffix?: string;
  onChange: (value: number | null) => void;
}) {
  const decrement = () => {
    const base = value ?? min + step;
    const next = Math.max(min, base - step);
    onChange(next <= min && value !== null ? null : next);
  };

  const increment = () => {
    const base = value ?? min;
    const next = Math.min(max, base + step);
    onChange(next);
  };

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between">
        <span className="text-[11px] text-[#68707d]">{label}</span>
        {value !== null && (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="text-[10px] font-mono text-[#68707d] hover:text-[#edeff2]"
          >
            Clear
          </button>
        )}
      </div>
      <div className="flex items-center h-8 rounded bg-[#15181e] border border-[#252a34] focus-within:border-[#c94a43] hover:border-[#3c4454] overflow-hidden transition-colors">
        <button
          type="button"
          onClick={decrement}
          aria-label={`Decrease ${label}`}
          className="h-full px-2 text-[#68707d] hover:text-[#edeff2] hover:bg-[#1c2028] border-r border-[#252a34] transition-colors"
        >
          <Minus className="w-3 h-3" />
        </button>
        <div className="flex-1 flex items-center px-2 min-w-0">
          {prefix && (
            <span className="text-[11px] font-mono text-[#68707d] mr-1">
              {prefix}
            </span>
          )}
          <input
            type="number"
            min={min}
            max={max}
            step={step}
            value={value ?? ""}
            placeholder={placeholder ?? "Any"}
            onChange={(e) => {
              const raw = e.target.value.trim();
              if (!raw) {
                onChange(null);
                return;
              }
              const parsed = Number(raw);
              if (Number.isFinite(parsed)) {
                onChange(Math.max(min, Math.min(max, parsed)));
              }
            }}
            className="no-spinner w-full bg-transparent text-xs font-mono tabular-nums text-[#edeff2] placeholder:text-[#68707d] focus:outline-none text-center"
          />
          {suffix && (
            <span className="text-[11px] font-mono text-[#68707d] ml-1">
              {suffix}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={increment}
          aria-label={`Increase ${label}`}
          className="h-full px-2 text-[#68707d] hover:text-[#edeff2] hover:bg-[#1c2028] border-l border-[#252a34] transition-colors"
        >
          <Plus className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
}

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

export function CurrencyCountrySelect({
  value,
  onChange,
}: {
  value: string;
  onChange: (countryCode: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const active = getEshopCountry(value);
  const query = search.trim().toLowerCase();
  const filtered = query
    ? ESHOP_COUNTRIES.filter(
        (c) =>
          c.countryName.toLowerCase().includes(query) ||
          c.currency.toLowerCase().includes(query) ||
          c.countryCode.toLowerCase().includes(query)
      )
    : ESHOP_COUNTRIES;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={`Select eShop currency (current: ${active.countryName} ${active.currency})`}
        title={`eShop Currency: ${active.countryName} (${active.currency})`}
        className="h-9 px-2.5 rounded bg-transparent border-0 hover:bg-[#1c2028] text-xs font-medium inline-flex items-center gap-1.5 text-[#edeff2] transition-colors cursor-pointer"
      >
        <span className="font-mono">{active.currency}</span>
        <span className="hidden md:inline text-[11px] font-mono text-[#68707d]">
          {active.countryCode}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-[#68707d] transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-1.5 w-64 z-50 rounded bg-[#15181e] border border-[#252a34] shadow-xl overflow-hidden">
          <div className="relative p-1.5 border-b border-[#252a34]">
            <Search className="w-3.5 h-3.5 text-[#68707d] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Country or currency (USD, JP)..."
              className="w-full h-7 pl-7 pr-7 text-[11px] rounded bg-[#0e1014] border border-[#252a34] text-[#edeff2] placeholder:text-[#68707d] focus:outline-none focus:border-[#c94a43]"
            />
            {search && (
              <button
                type="button"
                aria-label="Clear currency search"
                onClick={() => setSearch("")}
                className="p-0.5 rounded bg-transparent border-0 hover:bg-[#1c2028] text-[#68707d] hover:text-[#edeff2] absolute right-2.5 top-1/2 -translate-y-1/2 transition-colors"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="max-h-64 overflow-y-auto overlay-scroll-host p-1 space-y-0.5">
            {filtered.length === 0 ? (
              <p className="py-3 text-center text-[11px] text-[#68707d]">
                No dedicated eShop country matched
              </p>
            ) : (
              filtered.map((country) => {
                const isSelected = country.countryCode === active.countryCode;
                return (
                  <button
                    key={country.countryCode}
                    type="button"
                    onClick={() => {
                      onChange(country.countryCode);
                      setOpen(false);
                      setSearch("");
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded text-left text-[11px] transition-colors ${
                      isSelected
                        ? "bg-[#1c2028] text-[#edeff2] font-medium"
                        : "text-[#9ba3b0] hover:bg-[#1c2028]/70 hover:text-[#edeff2]"
                    }`}
                  >
                    <span className="truncate">{country.countryName}</span>
                    <span className="inline-flex items-center gap-1.5 shrink-0 font-mono">
                      <span className="text-[#68707d]">{country.currency}</span>
                      <Check
                        className={`w-3 h-3 ${
                          isSelected ? "text-[#c94a43]" : "text-transparent"
                        }`}
                      />
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
