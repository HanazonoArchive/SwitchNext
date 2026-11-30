"use client";

import { getRatingStyle, isUnratedGame } from "@/lib/ratingStyle";
import type { GameRecord, ScoreBreakdown } from "@/lib/types";
import {
  formatConsoleLabel,
  formatHiddenGemHint,
  formatTag,
  formatTrackRecordHint,
} from "./dossierFormatters";

function MeterRow({
  label,
  value,
  hint,
}: {
  label: string;
  value: number;
  hint: string;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  const ratingStyle = getRatingStyle(clamped);
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[12px]">
        <span className="text-[#9ba3b0]">{label}</span>
        <span className="font-mono tabular-nums">
          <span className={`font-semibold ${ratingStyle.textClass}`}>
            {clamped}
          </span>
          <span className="text-[#68707d]">/100</span>
        </span>
      </div>
      <div className="h-1.5 w-full bg-[#0e1014] rounded-sm overflow-hidden border border-[#252a34]">
        <div
          data-meter-width={`${clamped}%`}
          className={`dossier-meter-fill h-full ${ratingStyle.barClass}`}
          style={{ width: `${clamped}%` }}
        />
      </div>
      <p className="text-[11px] text-[#68707d]">{hint}</p>
    </div>
  );
}

export function DossierDetailsTable({ game }: { game: GameRecord }) {
  return (
    <div className="space-y-2">
      <div className="text-[11px] font-mono uppercase tracking-wider text-[#68707d]">
        Game Details
      </div>
      <div className="border border-[#252a34] rounded overflow-hidden text-xs">
        <table className="w-full text-left">
          <tbody className="divide-y divide-[#252a34] bg-[#15181e]/60">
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
  return (
    <div className="space-y-3.5">
      <div className="text-[11px] font-mono uppercase tracking-wider text-[#68707d]">
        Score Breakdown
      </div>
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
      {isUnratedGame(game) ? (
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[12px]">
            <span className="text-[#9ba3b0]">Overall Rating</span>
            <span className="font-mono text-[#9ba3b0]">Unrated</span>
          </div>
          <p className="text-[11px] text-[#68707d]">
            Unrated: no critic or player reviews yet
          </p>
        </div>
      ) : (
        <MeterRow
          label="Overall Rating"
          value={game.effectiveQualityScore}
          hint={`Critics ${game.criticScore ?? "—"}/100 (${game.criticCount} reviews) | Players ${game.userScore ?? "—"}/100 (${game.userCount})${game.postLaunchRedemption ? " | Improved with updates" : ""}`}
        />
      )}
      <MeterRow
        label="Track Record"
        value={game.craftLegitimacyScore}
        hint={formatTrackRecordHint(game)}
      />
      {isUnratedGame(game) ? (
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[12px]">
            <span className="text-[#9ba3b0]">Hidden Gem</span>
            <span className="font-mono text-[#68707d]">—</span>
          </div>
          <div className="h-1.5 w-full bg-[#0e1014] rounded-sm overflow-hidden border border-[#252a34]" />
          <p className="text-[11px] text-[#68707d]">
            {formatHiddenGemHint({
              score: scores.hiddenGem,
              criticCount: game.criticCount,
              userCount: game.userCount,
              wikiPageviews30d: game.wikiPageviews30d,
            })}
          </p>
        </div>
      ) : (
        <MeterRow
          label="Hidden Gem"
          value={scores.hiddenGem}
          hint={formatHiddenGemHint({
            score: scores.hiddenGem,
            criticCount: game.criticCount,
            userCount: game.userCount,
            wikiPageviews30d: game.wikiPageviews30d,
          })}
        />
      )}
    </div>
  );
}

export function DossierDetailsAndMeters({
  game,
  scores,
}: {
  game: GameRecord;
  scores: ScoreBreakdown | null;
}) {
  return (
    <>
      <DossierDetailsTable game={game} />
      <DossierScoreMeters game={game} scores={scores} />
    </>
  );
}
