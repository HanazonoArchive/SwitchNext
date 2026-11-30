"use client";

import { useState } from "react";
import { ExternalLink } from "lucide-react";
import { InlineLoadingRow } from "@/components/LoadingScreen";
import {
  formatCurrencyAmount,
  formatPriceFromUsd,
  getEshopCountry,
} from "@/lib/currency";
import { getDossierDisplayOffers } from "@/lib/pricing";
import { toSafeHttpUrl } from "@/lib/security/inputSanitizer";
import type { DlcItem, GameRecord } from "@/lib/types";
import { SectionLabel } from "./DossierSummaryAndTags";

const INITIAL_DLC_SHOWN = 3;

function EshopLink({ href }: { href: string | null }) {
  if (!href) return <span className="text-[#68707d]">—</span>;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 text-[#9ba3b0] hover:text-[#edeff2]"
    >
      eShop <ExternalLink className="w-3 h-3" />
    </a>
  );
}

/**
 * Right-column SwitchNext store panel showing Regional Availability & Pricing,
 * capped DLC & Add-ons table (expandable), and external reference links.
 */
export function DossierOffersAndDlc({
  game,
  dlcs,
  isLoadingDlc,
  isLoadingLivePrices = false,
  countryCode,
  fxRates,
}: {
  game: GameRecord;
  dlcs: DlcItem[] | undefined;
  isLoadingDlc: boolean;
  isLoadingLivePrices?: boolean;
  countryCode: string;
  fxRates: Record<string, number>;
}) {
  const [showAllDlc, setShowAllDlc] = useState(false);
  const selectedCountry = getEshopCountry(countryCode);
  const { offersToShow, cheapestOffer, pricedOfferCount } =
    getDossierDisplayOffers(game);
  const safeWikipediaUrl = toSafeHttpUrl(game.wikipediaUrl);
  const safeIgdbUrl = toSafeHttpUrl(game.igdbUrl);

  const visibleDlcs =
    dlcs && !showAllDlc ? dlcs.slice(0, INITIAL_DLC_SHOWN) : dlcs ?? [];
  const hiddenDlcCount = dlcs ? Math.max(0, dlcs.length - visibleDlcs.length) : 0;

  return (
    <div className="space-y-5">
      <section className="rounded-md border border-[#252a34] bg-[#15181e] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <SectionLabel>Regional Availability &amp; Pricing</SectionLabel>
          {isLoadingLivePrices && (
            <span className="text-[10px] font-mono text-[#68707d]">
              Checking live...
            </span>
          )}
        </div>

        <div className="border border-[#252a34] rounded overflow-hidden">
          <table className="w-full text-xs text-left font-mono tabular-nums">
            <thead className="bg-[#1c2028] text-[#68707d] text-[10px] uppercase">
              <tr>
                <th className="py-2 px-3">Region</th>
                <th className="py-2 px-3">Status</th>
                <th className="py-2 px-3">{selectedCountry.currency} Equiv</th>
                <th className="py-2 px-3">Link</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#252a34] bg-[#0e1014]">
              {offersToShow.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-2.5 px-3 text-[#68707d]">
                    No regional eShop offers recorded.
                  </td>
                </tr>
              ) : (
                offersToShow.map((o) => {
                  const safeOfferUrl = toSafeHttpUrl(o.eshopUrl);
                  const isCheapest =
                    pricedOfferCount > 1 &&
                    cheapestOffer !== null &&
                    o.region === cheapestOffer.region;
                  const localPrice = o.salePrice ?? o.regularPrice;
                  return (
                    <tr key={o.region}>
                      <td className="py-2 px-3 text-[#edeff2]">
                        {o.region}
                        {isCheapest && (
                          <span className="ml-1.5 text-[10px] text-[#3fb978]">
                            Cheapest
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3 text-[#9ba3b0]">
                        {o.salesStatus}
                        {o.discountPct > 0 && !game.isDiscountSpam
                          ? ` (-${o.discountPct}%)`
                          : ""}
                      </td>
                      <td className="py-2 px-3 text-[#edeff2]">
                        {o.priceUsdEquiv != null ? (
                          <span>
                            {formatPriceFromUsd(
                              o.priceUsdEquiv,
                              selectedCountry.countryCode,
                              fxRates
                            )}
                            {o.currency !== selectedCountry.currency &&
                              localPrice != null && (
                                <span className="ml-1.5 text-[10px] text-[#68707d]">
                                  ({formatCurrencyAmount(localPrice, o.currency)})
                                </span>
                              )}
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="py-2 px-3">
                        <EshopLink href={safeOfferUrl} />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-md border border-[#252a34] bg-[#15181e] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <SectionLabel>DLC &amp; Add-ons</SectionLabel>
          {!isLoadingDlc && dlcs && dlcs.length > 0 && (
            <span className="text-[11px] font-mono text-[#68707d]">
              {dlcs.length} found
            </span>
          )}
        </div>

        {isLoadingDlc ? (
          <InlineLoadingRow label="Checking eShop DLC & add-ons..." />
        ) : !dlcs || dlcs.length === 0 ? (
          <div className="rounded border border-[#252a34] bg-[#0e1014] px-3 py-2.5 text-xs text-[#68707d]">
            No standalone DLC or expansion passes found on eShop.
          </div>
        ) : (
          <div className="space-y-2.5">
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
                  {visibleDlcs.map((dlc) => (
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
                      <td className="py-2 px-3 whitespace-nowrap tabular-nums text-[#edeff2]">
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
                        <EshopLink href={toSafeHttpUrl(dlc.eshopUrl)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {hiddenDlcCount > 0 && (
              <button
                type="button"
                onClick={() => setShowAllDlc(true)}
                className="w-full py-1.5 px-3 rounded border border-[#252a34] bg-[#0e1014] hover:border-[#3c4454] text-xs font-mono text-[#9ba3b0] hover:text-[#edeff2] transition-colors"
              >
                Show {hiddenDlcCount} more add-on{hiddenDlcCount === 1 ? "" : "s"}
              </button>
            )}
          </div>
        )}

        {(safeWikipediaUrl || safeIgdbUrl) && (
          <div className="pt-1 flex flex-wrap gap-2">
            {safeWikipediaUrl && (
              <a
                href={safeWikipediaUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono border border-[#252a34] rounded bg-[#0e1014] hover:border-[#3c4454] text-[#edeff2] transition-colors"
              >
                Wikipedia <ExternalLink className="w-3 h-3" />
              </a>
            )}
            {safeIgdbUrl && (
              <a
                href={safeIgdbUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono border border-[#252a34] rounded bg-[#0e1014] hover:border-[#3c4454] text-[#edeff2] transition-colors"
              >
                IGDB <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
