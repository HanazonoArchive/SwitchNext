"use client";

import { useEffect, useState } from "react";
import { DEFAULT_USD_FX_RATES } from "@/lib/currency";

/**
 * Fetches live USD foreign exchange rates from `/api/fx` with static fallback.
 */
export function useFxRates(): Record<string, number> {
  const [fxRates, setFxRates] = useState<Record<string, number>>(
    DEFAULT_USD_FX_RATES
  );

  useEffect(() => {
    let cancelled = false;
    fetch("/api/fx")
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: { rates?: Record<string, number> } | null) => {
        if (!cancelled && payload?.rates) {
          setFxRates(payload.rates);
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, []);

  return fxRates;
}
