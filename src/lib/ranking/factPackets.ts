import { getEffectiveDiscountPct, getEffectivePriceUsd } from "../pricing";
import type { ProductionTier, RankedGame, ReleaseOrigin } from "../types";

export interface CompactFactPacket {
  id: number;
  title: string;
  year: number | null;
  origin: ReleaseOrigin;
  tier: ProductionTier;
  console: string;
  s2_upg: boolean;
  q: number;
  gem: number;
  taste: number;
  h: number | null;
  reg: string;
  usd: number | null;
  disc: number;
  eng: boolean;
  demo: boolean;
  perf: string;
  redemp: boolean;
  pulled_by: string[];
  tags: string[];
  hook: string | null;
}

/**
 * Serializes ranked candidates into compact bounded JSON packets sized for AI
 * shelf generation while remaining strictly under the character budget.
 */
export function serializeFactPackets(
  ranked: RankedGame[],
  maxChars = 14000
): { packets: CompactFactPacket[]; approxTokens: number } {
  const packets: CompactFactPacket[] = [];
  let charCount = 2;

  for (const item of ranked) {
    const g = item.game;
    const packet: CompactFactPacket = {
      id: g.id,
      title: g.title,
      year: g.firstReleaseYear,
      origin: g.releaseOrigin,
      tier: g.productionTier,
      console: g.targetConsole,
      s2_upg: g.hasSwitch2Upgrade,
      q: Math.round(g.effectiveQualityScore),
      gem: Math.round(item.scores.hiddenGem),
      taste: Math.round(item.scores.tasteMatch),
      h: g.hltbMainH,
      reg: g.regionsAvailable.join("/"),
      usd: getEffectivePriceUsd(g),
      disc: getEffectiveDiscountPct(g),
      eng: g.supportsEnglish,
      demo: g.hasDemo,
      perf: g.switchPerfTier,
      redemp: g.postLaunchRedemption,
      pulled_by: item.scores.matchedPulledBy,
      tags: [...g.mechanicsTags, ...g.genres].slice(0, 5),
      hook: g.oneLineHook ? g.oneLineHook.slice(0, 110) : null,
    };
    const serializedLen = JSON.stringify(packet).length + 1;
    if (charCount + serializedLen > maxChars) break;
    packets.push(packet);
    charCount += serializedLen;
  }

  return {
    packets,
    approxTokens: Math.ceil(charCount / 3.8),
  };
}
