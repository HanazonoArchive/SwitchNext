"use client";

import { Languages, ShieldAlert } from "lucide-react";
import type { GameRecord } from "@/lib/types";
import { getVerdictRowLabel } from "./dossierFormatters";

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
  const verdictRowLabel = getVerdictRowLabel({
    isEditorialVerdict,
    isTranslated: isVerdictTranslated,
  });
  const showCallouts = Boolean(
    verdictText ||
      matchedText ||
      distinctCaveat ||
      game.isDiscountSpam ||
      game.switchPerfTier !== "unknown"
  );

  return (
    <div className="space-y-6">
      {descriptionParagraph && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#68707d]">
              Overview
            </div>
            {hasJapaneseDescription && (
              <button
                type="button"
                disabled={isTranslatingDescription}
                onClick={onToggleTranslate}
                className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-mono rounded bg-transparent hover:bg-[#1c2028] text-[#9ba3b0] hover:text-[#edeff2] transition-colors disabled:opacity-50"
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
          <p className="text-[13px] text-[#c5ccd6] leading-relaxed">
            {displayedDescription}
          </p>
          {hasTranslateError && (
            <p className="text-[11px] text-[#d99b38]">
              Translation unavailable right now.
            </p>
          )}
        </div>
      )}

      {allTags.length > 0 && (
        <div className="space-y-2">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#68707d]">
            Genres &amp; Tags
          </div>
          <div className="flex flex-wrap gap-1.5">
            {allTags.map((tag) => (
              <span
                key={tag}
                className="px-2.5 py-0.5 text-[11px] rounded bg-[#15181e] border border-[#252a34] text-[#9ba3b0]"
              >
                {tag}
              </span>
            ))}
          </div>
        </div>
      )}

      {showCallouts && (
        <div className="rounded-md border border-[#252a34] bg-[#15181e]/70 overflow-hidden text-xs">
          <dl className="divide-y divide-[#252a34]">
            {verdictText && (
              <div className="px-3.5 py-2.5 grid grid-cols-[112px_1fr] gap-3 items-baseline">
                <dt className="text-[11px] font-mono text-[#68707d]">
                  {verdictRowLabel}
                </dt>
                <dd className="text-[#edeff2] leading-relaxed">
                  {isTranslatingVerdict ? (
                    <span className="text-[#9ba3b0] italic">
                      {isEditorialVerdict
                        ? "Translating verdict to English..."
                        : "Translating store description to English..."}
                    </span>
                  ) : (
                    displayedVerdict
                  )}
                </dd>
              </div>
            )}
            {matchedText && (
              <div className="px-3.5 py-2.5 grid grid-cols-[112px_1fr] gap-3 items-baseline">
                <dt className="text-[11px] font-mono text-[#68707d]">
                  Matched On
                </dt>
                <dd className="text-[#9ba3b0]">{matchedText}</dd>
              </div>
            )}
            {game.switchPerfTier !== "unknown" && (
              <div className="px-3.5 py-2.5 grid grid-cols-[112px_1fr] gap-3 items-baseline">
                <dt className="text-[11px] font-mono text-[#68707d]">
                  Performance
                </dt>
                <dd className="text-[#9ba3b0]">{perfText}</dd>
              </div>
            )}
            {distinctCaveat && (
              <div className="px-3.5 py-2.5 grid grid-cols-[112px_1fr] gap-3 items-baseline">
                <dt className="text-[11px] font-mono text-[#68707d]">Notes</dt>
                <dd className="text-[#d99b38]">{distinctCaveat}</dd>
              </div>
            )}
            {game.isDiscountSpam && (
              <div className="px-3.5 py-2.5 grid grid-cols-[112px_1fr] gap-3 items-baseline">
                <dt className="text-[11px] font-mono text-[#c94a43]">
                  Warning
                </dt>
                <dd className="flex items-center gap-1.5 text-[#c94a43]">
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                  Flagged by Discount-Spam Detector
                </dd>
              </div>
            )}
          </dl>
        </div>
      )}
    </div>
  );
}
