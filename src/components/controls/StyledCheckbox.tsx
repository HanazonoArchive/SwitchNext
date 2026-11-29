"use client";

import { Check } from "lucide-react";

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
