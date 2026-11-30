"use client";

import { LayoutGrid, List, RefreshCw, Rows3 } from "lucide-react";
import { DISCOVERY_MODES, SORT_OPTIONS } from "@/lib/storage/catalogConstants";
import type {
  DiscoverFilters,
  SortOrder,
  ViewMode,
} from "@/lib/types";
import { StyledSelect } from "../controls/StyledSelect";

export function ModeToolbar({
  filters,
  sortBy,
  viewMode,
  totalMatched,
  hasData,
  onUpdateFilters,
  onChangeSortBy,
  onChangeViewMode,
  onRefresh,
}: {
  filters: DiscoverFilters;
  sortBy: SortOrder;
  viewMode: ViewMode;
  totalMatched: number;
  hasData: boolean;
  onUpdateFilters: (updater: (prev: DiscoverFilters) => DiscoverFilters) => void;
  onChangeSortBy: (nextSort: SortOrder) => void;
  onChangeViewMode: (nextMode: ViewMode) => void;
  onRefresh: () => void;
}) {
  return (
    <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-3 pb-3 border-b border-[#252a34]">
      <div className="flex flex-col gap-1.5 min-w-0">
        {[DISCOVERY_MODES.slice(0, 6), DISCOVERY_MODES.slice(6)].map(
          (rowModes, rowIdx) => (
            <div key={rowIdx} className="flex flex-wrap items-center gap-1.5">
              {rowModes.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() =>
                    onUpdateFilters((prev) =>
                      prev.mode === m.id ? prev : { ...prev, mode: m.id }
                    )
                  }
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
          )
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <StyledSelect
          value={sortBy}
          className="w-44"
          onChange={(v) => onChangeSortBy(v as SortOrder)}
          options={SORT_OPTIONS}
        />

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
              onClick={() => onChangeViewMode(id)}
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

        {hasData && (
          <div className="flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-[#68707d]">
            <span>{totalMatched} matched</span>
            <button
              type="button"
              onClick={onRefresh}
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
  );
}
