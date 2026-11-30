"use client";

import { getRatingStyle, isUnratedGame } from "@/lib/ratingStyle";
import type { GameRecord, ScoreBreakdown } from "@/lib/types";
import {
  formatConsoleLabel,
  formatHiddenGemHint,
  formatTag,
  formatTrackRecordHint,
} from "./dossierFormatters";
import { SectionLabel } from "./DossierSummaryAndTags";

function MeterRow({
  label,
  value,
  hint,
}: {
  label: string;
  value: number | null;
  hint: string;
}) {
  const clamped =
    value === null ? null : Math.max(0, Math.min(100, Math.round(value)));
  const ratingStyle = clamped === null ? null : getRatingStyle(clamped);
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between text-[13px]">
        <span className="text-[#c5ccd6]">{label}</span>
        <span className="font-mono tabular-nums text-xs">
          {clamped === null || ratingStyle === null ? (
            <span className="text-[#68707d]">—</span>
          ) : (
            <>
              <span className={`font-semibold ${ratingStyle.textClass}`}>
                {clamped}
              </span>
              <span className="text-[#68707d]">/100</span>
            </>
          )}
        </span>
      </div>
      <div className="h-1 w-full bg-[#1c2028] rounded-full overflow-hidden">
        {clamped !== null && ratingStyle !== null && (
          <div
            data-meter-width={`${clamped}%`}
            className={`dossier-meter-fill h-full rounded-full ${ratingStyle.barClass}`}
            style={{ width: `${clamped}%` }}
          />
        )}
      </div>
      <p className="text-[11px] text-[#68707d]">{hint}</p>
    </div>
  );
}

/** The handful of facts people check before buying, shown as a quiet row. */
export function DossierKeyFacts({ game }: { game: GameRecord }) {
  const facts: Array<{ label: string; value: string; muted?: boolean }> = [
    {
      label: "Main story",
      value: game.hltbMainH ? `${game.hltbMainH}h` : "Unknown",
      muted: !game.hltbMainH,
    },
    {
      label: "Players",
      value:
        game.gameModes.length > 0 ? game.gameModes.join(", ") : "Single player",
    },
    {
      label: "English",
      value: game.supportsEnglish ? "Supported" : "Not supported",
      muted: !game.supportsEnglish,
    },
    { label: "Runs on", value: formatConsoleLabel(game.targetConsole) },
  ];
  if (game.hltbCompH) {
    facts.splice(1, 0, { label: "100% completion", value: `${game.hltbCompH}h` });
  }

  return (
    <dl className="grid grid-cols-2 sm:flex sm:flex-wrap gap-x-12 gap-y-4">
      {facts.map((f) => (
        <div key={f.label} className="min-w-0">
          <dt className="text-[11px] font-mono text-[#68707d]">{f.label}</dt>
          <dd
            className={`mt-0.5 text-sm truncate ${
              f.muted ? "text-[#68707d]" : "text-[#edeff2]"
            }`}
            title={f.value}
          >
            {f.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function DossierScoreMeters({
  game,
  scores,
  showTasteMatch = true,
}: {
  game: GameRecord;
  scores: ScoreBreakdown | null;
  showTasteMatch?: boolean;
}) {
  if (!scores) return null;
  const unrated = isUnratedGame(game);
  const gemHint = formatHiddenGemHint({
    score: scores.hiddenGem,
    criticCount: game.criticCount,
    userCount: game.userCount,
    wikiPageviews30d: game.wikiPageviews30d,
  });
  return (
    <section className="space-y-4">
      <SectionLabel>How it scores</SectionLabel>
      {showTasteMatch && (
        <MeterRow
          label="Taste match"
          value={scores.tasteMatch}
          hint={
            scores.matchedTags.length > 0
              ? `Fits your library: ${scores.matchedTags.map(formatTag).join(", ")}`
              : "How closely this game matches your library and filters"
          }
        />
      )}
      <MeterRow
        label="Overall rating"
        value={unrated ? null : game.effectiveQualityScore}
        hint={
          unrated
            ? "No critic or player reviews yet"
            : `${game.criticCount} critic and ${game.userCount.toLocaleString()} player reviews${
                game.postLaunchRedemption ? " · improved with updates" : ""
              }`
        }
      />
      <MeterRow
        label="Track record"
        value={game.craftLegitimacyScore}
        hint={formatTrackRecordHint(game)}
      />
      <MeterRow
        label="Hidden gem"
        value={unrated ? null : scores.hiddenGem}
        hint={gemHint}
      />
    </section>
  );
}
