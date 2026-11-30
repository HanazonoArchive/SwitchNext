"use client";

import { ChevronRight, ExternalLink } from "lucide-react";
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
  const selectedCountry = getEshopCountry(countryCode);
  const { offersToShow, cheapestOffer, pricedOfferCount } =
    getDossierDisplayOffers(game);
  const safeWikipediaUrl = toSafeHttpUrl(game.wikipediaUrl);
  const safeIgdbUrl = toSafeHttpUrl(game.igdbUrl);

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <div className="flex items-baseline justify-between gap-2">
          <SectionLabel>Where to buy</SectionLabel>
          {isLoadingLivePrices && (
            <span className="text-[10px] font-mono text-[#68707d]">
              Checking live prices…
            </span>
          )}
        </div>
        {offersToShow.length === 0 ? (
          <p className="text-xs text-[#68707d]">
            No regional eShop offers recorded.
          </p>
        ) : (
          <div className="rounded-md border border-[#252a34] overflow-hidden">
            <table className="w-full text-left text-xs font-mono tabular-nums">
              <tbody className="divide-y divide-[#252a34]">
                {offersToShow.map((o) => {
                  const isCheapest =
                    pricedOfferCount > 1 &&
                    cheapestOffer !== null &&
                    o.region === cheapestOffer.region;
                  const localPrice = o.salePrice ?? o.regularPrice;
                  return (
                    <tr
                      key={o.region}
                      className={isCheapest ? "bg-[#3fb978]/[0.06]" : ""}
                    >
                      <td className="py-2.5 px-3.5 text-[#edeff2] w-16">
                        {o.region}
                      </td>
                      <td className="py-2.5 px-3.5">
                        {o.priceUsdEquiv != null ? (
                          <span className="text-[#edeff2]">
                            {formatPriceFromUsd(
                              o.priceUsdEquiv,
                              selectedCountry.countryCode,
                              fxRates
                            )}
                          </span>
                        ) : (
                          <span className="text-[#68707d]">
                            {o.salesStatus === "onsale" ? "—" : "Not sold"}
                          </span>
                        )}
                        {o.currency !== selectedCountry.currency &&
                          localPrice != null && (
                            <span className="ml-1.5 text-[10px] text-[#68707d]">
                              {formatCurrencyAmount(localPrice, o.currency)}
                            </span>
                          )}
                      </td>
                      <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                        {isCheapest && (
                          <span className="mr-2 text-[10px] text-[#3fb978]">
                            Cheapest
                          </span>
                        )}
                        {o.discountPct > 0 && !game.isDiscountSpam && (
                          <span className="text-[#3fb978]">-{o.discountPct}%</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3.5 text-right w-20">
                        <EshopLink href={toSafeHttpUrl(o.eshopUrl)} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section>
        {isLoadingDlc ? (
          <InlineLoadingRow label="Checking eShop DLC & add-ons..." />
        ) : !dlcs || dlcs.length === 0 ? (
          <p className="text-xs text-[#68707d]">No DLC or add-ons on the eShop.</p>
        ) : (
          <details className="group">
            <summary className="flex items-center gap-1.5 cursor-pointer list-none text-[13px] text-[#c5ccd6] hover:text-[#edeff2] [&::-webkit-details-marker]:hidden">
              <ChevronRight className="w-3.5 h-3.5 text-[#68707d] transition-transform group-open:rotate-90" />
              DLC &amp; add-ons
              <span className="font-mono text-[11px] text-[#68707d]">
                ({dlcs.length})
              </span>
            </summary>
            <ul className="mt-3 space-y-3 pl-5">
              {dlcs.map((dlc) => (
                <li
                  key={dlc.id}
                  className="flex items-start justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="text-[#edeff2] leading-snug">{dlc.title}</div>
                    {dlc.releaseDate && (
                      <div className="text-[10px] font-mono text-[#68707d] mt-0.5">
                        {dlc.region} · {dlc.releaseDate}
                      </div>
                    )}
                  </div>
                  <div className="shrink-0 text-right font-mono tabular-nums space-y-0.5">
                    <div className="text-[#edeff2]">
                      {dlc.currentPriceUsd != null && dlc.currentPriceUsd > 0
                        ? formatPriceFromUsd(
                            dlc.currentPriceUsd,
                            selectedCountry.countryCode,
                            fxRates
                          )
                        : dlc.priceFormatted ?? "—"}
                      {dlc.discountPct > 0 && (
                        <span className="ml-1 text-[10px] text-[#3fb978]">
                          -{dlc.discountPct}%
                        </span>
                      )}
                    </div>
                    <EshopLink href={toSafeHttpUrl(dlc.eshopUrl)} />
                  </div>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      {(safeWikipediaUrl || safeIgdbUrl) && (
        <div className="flex flex-wrap gap-4 text-xs">
          {safeWikipediaUrl && (
            <a
              href={safeWikipediaUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[#9ba3b0] hover:text-[#edeff2]"
            >
              Wikipedia <ExternalLink className="w-3 h-3" />
            </a>
          )}
          {safeIgdbUrl && (
            <a
              href={safeIgdbUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[#9ba3b0] hover:text-[#edeff2]"
            >
              IGDB <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>
      )}
    </div>
  );
}
