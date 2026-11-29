"use client";

import { ExternalLink } from "lucide-react";
import { formatPriceFromUsd, getEshopCountry } from "@/lib/currency";
import type { DlcItem, GameRecord } from "@/lib/types";

export function DossierOffersAndDlc({
  game,
  dlcs,
  isLoadingDlc,
  countryCode,
  fxRates,
}: {
  game: GameRecord;
  dlcs: DlcItem[] | undefined;
  isLoadingDlc: boolean;
  countryCode: string;
  fxRates: Record<string, number>;
}) {
  const selectedCountry = getEshopCountry(countryCode);

  return (
    <>
      <div className="space-y-2">
        <div className="text-[11px] font-mono uppercase tracking-wider text-[#68707d]">
          Regional Availability & Pricing
        </div>
        <div className="border border-[#252a34] rounded overflow-hidden text-xs">
          <table className="w-full text-left font-mono tabular-nums">
            <thead className="bg-[#1c2028] text-[#9ba3b0] text-[11px]">
              <tr>
                <th className="py-2 px-3">Region</th>
                <th className="py-2 px-3">Status</th>
                <th className="py-2 px-3">
                  {selectedCountry.currency === "USD"
                    ? "USD Equiv"
                    : `${selectedCountry.currency} Equiv`}
                </th>
                <th className="py-2 px-3">Link</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#252a34] bg-[#0e1014]">
              {game.offers.map((o) => (
                <tr key={o.region}>
                  <td className="py-2 px-3 text-[#edeff2]">{o.region}</td>
                  <td className="py-2 px-3 text-[#9ba3b0]">
                    {o.salesStatus}
                    {o.discountPct > 0 && !game.isDiscountSpam
                      ? ` (-${o.discountPct}%)`
                      : ""}
                  </td>
                  <td className="py-2 px-3 text-[#edeff2]">
                    {o.priceUsdEquiv != null
                      ? formatPriceFromUsd(
                          o.priceUsdEquiv,
                          selectedCountry.countryCode,
                          fxRates
                        )
                      : "—"}
                  </td>
                  <td className="py-2 px-3">
                    {o.eshopUrl ? (
                      <a
                        href={o.eshopUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[#9ba3b0] hover:text-[#edeff2]"
                      >
                        eShop <ExternalLink className="w-3 h-3" />
                      </a>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#68707d]">
            DLC &amp; Add-ons
          </div>
          {!isLoadingDlc && dlcs && dlcs.length > 0 && (
            <span className="text-[11px] font-mono text-[#68707d]">
              {dlcs.length} found
            </span>
          )}
        </div>
        {isLoadingDlc ? (
          <div className="rounded border border-[#252a34] bg-[#0e1014] p-3 space-y-2">
            <div className="h-3 w-3/4 rounded skeleton-shimmer" />
            <div className="h-3 w-1/2 rounded skeleton-shimmer" />
          </div>
        ) : !dlcs || dlcs.length === 0 ? (
          <div className="rounded border border-[#252a34] bg-[#0e1014] px-3.5 py-2.5 text-[11px] text-[#68707d]">
            No standalone DLC or expansion passes found on eShop.
          </div>
        ) : (
          <div className="border border-[#252a34] rounded overflow-hidden">
            <table className="w-full text-xs text-left font-mono">
              <thead className="bg-[#1c2028] text-[#68707d] text-[10px] uppercase">
                <tr>
                  <th className="py-2 px-3">Add-on</th>
                  <th className="py-2 px-3">Price</th>
                  <th className="py-2 px-3">Link</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#252a34] bg-[#0e1014]">
                {dlcs.map((dlc) => (
                  <tr key={dlc.id}>
                    <td className="py-2 px-3">
                      <div className="font-sans text-[#edeff2] leading-snug">
                        {dlc.title}
                      </div>
                      {dlc.releaseDate && (
                        <div className="text-[10px] text-[#68707d] mt-0.5">
                          {dlc.region} | {dlc.releaseDate}
                        </div>
                      )}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap text-[#edeff2]">
                      <span>
                        {dlc.currentPriceUsd != null && dlc.currentPriceUsd > 0
                          ? formatPriceFromUsd(
                              dlc.currentPriceUsd,
                              selectedCountry.countryCode,
                              fxRates
                            )
                          : dlc.priceFormatted ?? "—"}
                      </span>
                      {dlc.discountPct > 0 && (
                        <span className="ml-1 text-[10px] text-[#3fb978]">
                          (-{dlc.discountPct}%)
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      {dlc.eshopUrl ? (
                        <a
                          href={dlc.eshopUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[#9ba3b0] hover:text-[#edeff2]"
                        >
                          eShop <ExternalLink className="w-3 h-3" />
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="pt-2 border-t border-[#252a34] flex flex-wrap gap-2">
        {game.wikipediaUrl && (
          <a
            href={game.wikipediaUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono border border-[#252a34] rounded bg-[#1c2028] hover:border-[#3c4454] text-[#edeff2]"
          >
            Wikipedia <ExternalLink className="w-3 h-3" />
          </a>
        )}
        {game.igdbUrl && (
          <a
            href={game.igdbUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono border border-[#252a34] rounded bg-[#1c2028] hover:border-[#3c4454] text-[#edeff2]"
          >
            IGDB <ExternalLink className="w-3 h-3" />
          </a>
        )}
      </div>
    </>
  );
}
