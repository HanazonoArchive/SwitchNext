"use client";

import { useEffect, useState } from "react";
import { DEFAULT_USD_FX_RATES } from "@/lib/currency";
import type { FxRatesResponse } from "@/lib/fxService";

/**
 * Uses server-hydrated USD FX rates immediately when available, or fetches `/api/fx`.
 */
export function useFxRates(
  initialFx?: FxRatesResponse | null
): Record<string, number> {
  const [fxRates, setFxRates] = useState<Record<string, number>>(
    () => initialFx?.rates ?? DEFAULT_USD_FX_RATES
  );

  useEffect(() => {
    if (initialFx && initialFx.source !== "fallback") {
      return;
    }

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
  }, [initialFx]);

  return fxRates;
}
