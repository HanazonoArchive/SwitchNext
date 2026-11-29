"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { ESHOP_COUNTRIES, getEshopCountry } from "@/lib/currency";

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
