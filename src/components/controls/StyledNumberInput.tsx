"use client";

import { Minus, Plus } from "lucide-react";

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
