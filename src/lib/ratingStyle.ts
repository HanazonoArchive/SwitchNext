export interface RatingVisualStyle {
  /** Box badge for tiles/cards: bright grade background, crisp border, bold dark text */
  badgeClass: string;
  /** Plain colored text for detailed Score breakdown */
  textClass: string;
  /** Progress bar fill for Score meters */
  barClass: string;
}

export function getRatingStyle(score: number): RatingVisualStyle {
  const s = Math.max(0, Math.min(100, Math.round(score)));
  if (s >= 85) {
    return {
      badgeClass: "bg-[#22c55e] border-[#4ade80] text-[#052e16]",
      textClass: "text-[#4ade80]",
      barClass: "bg-[#22c55e]",
    };
  }
  if (s >= 75) {
    return {
      badgeClass: "bg-[#84cc16] border-[#a3e635] text-[#1a2e05]",
      textClass: "text-[#a3e635]",
      barClass: "bg-[#84cc16]",
    };
  }
  if (s >= 60) {
    return {
      badgeClass: "bg-[#eab308] border-[#facc15] text-[#271b02]",
      textClass: "text-[#facc15]",
      barClass: "bg-[#eab308]",
    };
  }
  if (s >= 45) {
    return {
      badgeClass: "bg-[#f97316] border-[#fb923c] text-[#290f02]",
      textClass: "text-[#fb923c]",
      barClass: "bg-[#f97316]",
    };
  }
  return {
    badgeClass: "bg-[#ef4444] border-[#f87171] text-[#2a0707]",
    textClass: "text-[#f87171]",
    barClass: "bg-[#ef4444]",
  };
}
