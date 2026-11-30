"use client";

import { useState } from "react";
import { Languages, ShieldAlert } from "lucide-react";
import type { GameRecord } from "@/lib/types";
import { getVerdictRowLabel } from "./dossierFormatters";

/** Descriptions longer than this start collapsed behind "Read more". */
const COLLAPSE_AFTER_CHARS = 360;

export function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="text-[11px] font-mono uppercase tracking-wider text-[#68707d]">
      {children}
    </h2>
  );
}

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

  const notes: Array<{ label: string; value: React.ReactNode }> = [];
  if (verdictText) {
    notes.push({
      label: verdictRowLabel,
      value: isTranslatingVerdict ? (
        <span className="italic text-[#68707d]">Translating to English…</span>
      ) : (
        displayedVerdict
      ),
    });
  }
  if (game.switchPerfTier !== "unknown") {
    notes.push({ label: "Performance", value: perfText });
  }
  if (matchedText) {
    notes.push({ label: "Why it's here", value: matchedText });
  }

  return (
    <div className="space-y-8">
      {(game.isDiscountSpam || distinctCaveat) && (
        <div className="space-y-2">
          {game.isDiscountSpam && (
            <div className="flex items-start gap-2 rounded border border-[#c94a43]/50 bg-[#c94a43]/10 px-3.5 py-2.5 text-xs text-[#f0a49f]">
              <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              Flagged by the discount-spam detector. Its sale prices may not be
              real discounts.
            </div>
          )}
          {distinctCaveat && (
            <div className="rounded border border-[#d99b38]/40 bg-[#d99b38]/10 px-3.5 py-2.5 text-xs text-[#e8b866]">
              {distinctCaveat}
            </div>
          )}
        </div>
      )}

      {descriptionParagraph && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <SectionLabel>About this game</SectionLabel>
            {hasJapaneseDescription && (
              <button
                type="button"
                disabled={isTranslatingDescription}
                onClick={onToggleTranslate}
                className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[#9ba3b0] hover:text-[#edeff2] transition-colors disabled:opacity-50"
              >
                <Languages className="w-3 h-3" />
                {isTranslatingDescription
                  ? "Translating…"
                  : showingTranslation
                    ? "Show original"
                    : "Translate to English"}
              </button>
            )}
          </div>
          <p
            className={`text-sm text-[#c5ccd6] leading-relaxed max-w-prose ${
              isLong && !expanded ? "line-clamp-4" : ""
            }`}
          >
            {displayedDescription}
          </p>
          {isLong && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="text-xs text-[#9ba3b0] hover:text-[#edeff2]"
            >
              {expanded ? "Show less" : "Read more"}
            </button>
          )}
          {hasTranslateError && (
            <p className="text-[11px] text-[#d99b38]">
              Translation unavailable right now.
            </p>
          )}
        </section>
      )}

      {allTags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {allTags.map((tag) => (
            <span
              key={tag}
              className="px-2 py-0.5 text-[11px] rounded bg-[#15181e] text-[#9ba3b0]"
            >
              {tag}
            </span>
          ))}
        </div>
      )}

      {notes.length > 0 && (
        <dl className="space-y-3 text-[13px]">
          {notes.map((n) => (
            <div
              key={n.label}
              className="grid grid-cols-1 sm:grid-cols-[120px_1fr] gap-x-4 gap-y-0.5"
            >
              <dt className="text-[11px] font-mono text-[#68707d] pt-0.5">
                {n.label}
              </dt>
              <dd className="text-[#c5ccd6] leading-relaxed">{n.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
