"use client";

import { useState } from "react";
import { Languages, ShieldAlert } from "lucide-react";
import type { GameRecord } from "@/lib/types";
import { getVerdictRowLabel } from "./dossierFormatters";

const COLLAPSE_AFTER_CHARS = 380;

export function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="text-[11px] font-mono uppercase tracking-wider text-[#68707d]">
      {children}
    </h2>
  );
}

/**
 * Renders game description, genres & tags, and bordered Summary / Verdict callouts
 * inside the standard SwitchNext bordered panel style.
 */
export function DossierSummaryAndTags({
  game,
  descriptionParagraph,
  hasJapaneseDescription,
  displayedDescription,
  showingTranslation,
  isTranslatingDescription,
  hasTranslateError,
  onToggleTranslate,
  allTags,
  verdictText,
  isEditorialVerdict = false,
  isVerdictTranslated = false,
  isTranslatingVerdict,
  displayedVerdict,
  matchedText,
  perfText,
  distinctCaveat,
}: {
  game: GameRecord;
  descriptionParagraph: string | null;
  hasJapaneseDescription: boolean;
  displayedDescription: string | null;
  showingTranslation: boolean;
  isTranslatingDescription: boolean;
  hasTranslateError: boolean;
  onToggleTranslate: () => void;
  allTags: string[];
  verdictText: string | null | undefined;
  isEditorialVerdict?: boolean;
  isVerdictTranslated?: boolean;
  isTranslatingVerdict: boolean;
  displayedVerdict: string | null | undefined;
  matchedText: string | null;
  perfText: string;
  distinctCaveat: string | null;
}) {
  const [expanded, setExpanded] = useState(false);
  const verdictRowLabel = getVerdictRowLabel({
    isEditorialVerdict,
    isTranslated: isVerdictTranslated,
  });
  const isLong = (displayedDescription?.length ?? 0) > COLLAPSE_AFTER_CHARS;

  const summaryRows: Array<{ label: string; value: React.ReactNode }> = [];
  if (verdictText) {
    summaryRows.push({
      label: verdictRowLabel,
      value: isTranslatingVerdict ? (
        <span className="italic text-[#9ba3b0]">Translating to English...</span>
      ) : (
        displayedVerdict
      ),
    });
  }
  if (matchedText) {
    summaryRows.push({ label: "Matched On", value: matchedText });
  }
  if (game.switchPerfTier !== "unknown") {
    summaryRows.push({ label: "Performance", value: perfText });
  }
  if (distinctCaveat) {
    summaryRows.push({
      label: "Notes",
      value: <span className="text-[#d99b38]">{distinctCaveat}</span>,
    });
  }

  return (
    <section className="flex-1 h-full rounded-md border border-[#252a34] bg-[#15181e] p-4 space-y-5">
      {game.isDiscountSpam && (
        <div className="flex items-start gap-2 rounded border border-[#c94a43]/50 bg-[#c94a43]/10 px-3 py-2 text-xs text-[#f0a49f]">
          <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          Flagged by the discount-spam detector. Sale percentages may not reflect real value.
        </div>
      )}

      {descriptionParagraph && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <SectionLabel>Overview</SectionLabel>
            {hasJapaneseDescription && (
              <button
                type="button"
                disabled={isTranslatingDescription}
                onClick={onToggleTranslate}
                className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-mono rounded border border-[#252a34] bg-[#0e1014] hover:border-[#3c4454] text-[#9ba3b0] hover:text-[#edeff2] transition-colors disabled:opacity-50"
              >
                <Languages className="w-3 h-3" />
                {isTranslatingDescription
                  ? "Translating..."
                  : showingTranslation
                    ? "Show Original"
                    : "Translate to English"}
              </button>
            )}
          </div>
          <p
            className={`text-xs sm:text-[13px] text-[#c5ccd6] leading-relaxed ${
              isLong && !expanded ? "line-clamp-4" : ""
            }`}
          >
            {displayedDescription}
          </p>
          {isLong && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="text-xs font-mono text-[#9ba3b0] hover:text-[#edeff2] transition-colors"
            >
              {expanded ? "Show less" : "Read more"}
            </button>
          )}
          {hasTranslateError && (
            <p className="text-[11px] text-[#d99b38]">
              Translation unavailable right now.
            </p>
          )}
        </div>
      )}

      {allTags.length > 0 && (
        <div className="space-y-2">
          <SectionLabel>Genres &amp; Tags</SectionLabel>
          <div className="flex flex-wrap gap-1.5">
            {allTags.map((tag) => (
              <span
                key={tag}
                className="px-2 py-0.5 text-[11px] rounded border border-[#252a34] bg-[#0e1014] text-[#9ba3b0]"
              >
                {tag}
              </span>
            ))}
          </div>
        </div>
      )}

      {summaryRows.length > 0 && (
        <div className="rounded border border-[#252a34] bg-[#0e1014] overflow-hidden text-xs">
          <div className="px-3.5 py-2 border-b border-[#252a34] bg-[#15181e]/60 text-[11px] font-mono uppercase tracking-wider text-[#68707d]">
            Verdict &amp; Notes
          </div>
          <dl className="divide-y divide-[#252a34]">
            {summaryRows.map((row) => (
              <div
                key={row.label}
                className="px-3.5 py-2.5 grid grid-cols-[112px_1fr] gap-3 items-baseline"
              >
                <dt className="text-[11px] font-mono text-[#68707d]">
                  {row.label}
                </dt>
                <dd className="text-[#edeff2] leading-relaxed">{row.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </section>
  );
}
