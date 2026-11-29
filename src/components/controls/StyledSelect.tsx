"use client";

import { ChevronDown } from "lucide-react";

export interface SelectOption {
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
