import { connection } from "next/server";
import { getLiveOrCachedFxRates } from "@/lib/fxService";

export type { FxRatesResponse } from "@/lib/fxService";

export async function GET(): Promise<Response> {
  if (!process.env.VITEST) {
    await connection();
  }
  const payload = await getLiveOrCachedFxRates();
  return Response.json(payload);
}
