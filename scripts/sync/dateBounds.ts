/**
 * Computes runtime date/year boundaries for regional storefront fetches and merges
 * so ingestion never stops working across year rollovers.
 */
export function getReleaseYearCeiling(now = new Date()): number {
  return now.getUTCFullYear() + 2;
}

export function getEuRecentDateWindow(now = new Date()): {
  fromIso: string;
  toIso: string;
} {
  const from = new Date(
    Date.UTC(
      now.getUTCFullYear() - 2,
      now.getUTCMonth(),
      now.getUTCDate(),
      0,
      0,
      0
    )
  );
  const to = new Date(
    Date.UTC(
      now.getUTCFullYear() + 1,
      now.getUTCMonth(),
      now.getUTCDate(),
      23,
      59,
      59
    )
  );
  return {
    fromIso: from.toISOString().replace(/\.\d{3}Z$/, "Z"),
    toIso: to.toISOString().replace(/\.\d{3}Z$/, "Z"),
  };
}
