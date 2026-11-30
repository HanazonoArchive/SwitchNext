"use client";

import { getRatingStyle, isUnratedGame } from "@/lib/ratingStyle";
import type { GameRecord, ScoreBreakdown } from "@/lib/types";
import {
  formatConsoleLabel,
  formatHiddenGemHint,
  formatPerfLabel,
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
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="text-[#9ba3b0]">{label}</span>
        <span className="font-mono tabular-nums">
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
      <div className="h-1.5 w-full bg-[#0e1014] rounded-sm overflow-hidden border border-[#252a34]">
        {clamped !== null && ratingStyle !== null && (
          <div
            data-meter-width={`${clamped}%`}
            className={`dossier-meter-fill h-full ${ratingStyle.barClass}`}
            style={{ width: `${clamped}%` }}
          />
        )}
      </div>
      <p className="text-[11px] text-[#68707d]">{hint}</p>
    </div>
  );
}

/** Compact SwitchNext key-value details table inside a bordered card. */
export function DossierDetailsTable({ game }: { game: GameRecord }) {
  return (
    <div className="space-y-2">
      <SectionLabel>Game Details</SectionLabel>
      <div className="border border-[#252a34] rounded overflow-hidden text-xs">
        <table className="w-full text-left">
          <tbody className="divide-y divide-[#252a34] bg-[#0e1014]">
            <tr>
              <th className="py-2 px-3 w-40 font-mono text-[11px] font-normal text-[#68707d]">
                English Supported
              </th>
              <td className="py-2 px-3 text-[#edeff2]">
                {game.supportsEnglish ? "Yes" : "No"}
              </td>
            </tr>
            <tr>
              <th className="py-2 px-3 w-40 font-mono text-[11px] font-normal text-[#68707d]">
                Main Playtime
              </th>
              <td className="py-2 px-3 font-mono tabular-nums text-[#edeff2]">
                {game.hltbMainH ? `${game.hltbMainH}h` : "Not recorded"}
              </td>
            </tr>
            <tr>
              <th className="py-2 px-3 w-40 font-mono text-[11px] font-normal text-[#68707d]">
                Completionist Time
              </th>
              <td className="py-2 px-3 font-mono tabular-nums text-[#9ba3b0]">
                {game.hltbCompH ? `${game.hltbCompH}h` : "Not recorded"}
              </td>
            </tr>
            <tr>
              <th className="py-2 px-3 w-40 font-mono text-[11px] font-normal text-[#68707d]">
                Compatibility
              </th>
              <td className="py-2 px-3 text-[#9ba3b0]">
                {formatConsoleLabel(game.targetConsole)}
              </td>
            </tr>
            <tr>
              <th className="py-2 px-3 w-40 font-mono text-[11px] font-normal text-[#68707d]">
                Performance
              </th>
              <td className="py-2 px-3 text-[#9ba3b0]">
                {formatPerfLabel(game.switchPerfTier)}
              </td>
            </tr>
            <tr>
              <th className="py-2 px-3 w-40 font-mono text-[11px] font-normal text-[#68707d]">
                Play Modes
              </th>
              <td className="py-2 px-3 text-[#9ba3b0]">
                {game.gameModes.length > 0
                  ? game.gameModes.join(" | ")
                  : "Single player"}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * Combines SwitchNext square-crisp Score Breakdown meters and Game Details inside
 * a consistent bordered panel.
 */
export function DossierDetailsAndMeters({
  game,
  scores,
  showTasteMatch = true,
  contentRef,
}: {
  game: GameRecord;
  scores: ScoreBreakdown | null;
  showTasteMatch?: boolean;
  contentRef?: React.RefObject<HTMLDivElement | null>;
}) {
  const unrated = isUnratedGame(game);
  const gemHint = scores
    ? formatHiddenGemHint({
        score: scores.hiddenGem,
        criticCount: game.criticCount,
        userCount: game.userCount,
        wikiPageviews30d: game.wikiPageviews30d,
      })
    : "";

  return (
    <section className="flex-1 h-full rounded-md border border-[#252a34] bg-[#15181e] p-4">
      <div ref={contentRef} className="space-y-5">
        {scores && (
          <div className="space-y-3.5">
            <SectionLabel>Score Breakdown</SectionLabel>
            {showTasteMatch && (
              <MeterRow
                label="Taste Match"
                value={scores.tasteMatch}
                hint={
                  scores.matchedTags.length > 0
                    ? `Fits your preferences: ${scores.matchedTags.map(formatTag).join(", ")}`
                    : "How closely this game matches your library and filters"
                }
              />
            )}
            <MeterRow
              label="Overall Rating"
              value={unrated ? null : game.effectiveQualityScore}
              hint={
                unrated
                  ? "Not enough critic or player reviews yet"
                  : `Critics ${game.criticScore ?? "—"}/100 (${game.criticCount} reviews) | Players ${game.userScore ?? "—"}/100 (${game.userCount.toLocaleString()})${
                      game.postLaunchRedemption ? " | Improved with updates" : ""
                    }`
              }
            />
            <MeterRow
              label="Track Record"
              value={game.craftLegitimacyScore}
              hint={formatTrackRecordHint(game)}
            />
            <MeterRow
              label="Hidden Gem"
              value={unrated ? null : scores.hiddenGem}
              hint={gemHint}
            />
          </div>
        )}

        <DossierDetailsTable game={game} />
      </div>
    </section>
  );
}
