"use client";

import { useEffect, useRef, useState } from "react";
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
import { computeCollapsedDlcCount } from "./dossierFormatters";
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

function getVerticalBoxPadding(el: HTMLElement): number {
  const s = getComputedStyle(el);
  return (
    (parseFloat(s.paddingTop) || 0) +
    (parseFloat(s.paddingBottom) || 0) +
    (parseFloat(s.borderTopWidth) || 0) +
    (parseFloat(s.borderBottomWidth) || 0)
  );
}

/** Top-right card showing regional eShop availability and currency conversions. */
export function DossierRegionalOffersCard({
  game,
  isLoadingLivePrices = false,
  countryCode,
  fxRates,
}: {
  game: GameRecord;
  isLoadingLivePrices?: boolean;
  countryCode: string;
  fxRates: Record<string, number>;
}) {
  const selectedCountry = getEshopCountry(countryCode);
  const { offersToShow, cheapestOffer, pricedOfferCount } =
    getDossierDisplayOffers(game);

  return (
    <section className="flex-1 h-full rounded-md border border-[#252a34] bg-[#15181e] p-4 flex flex-col gap-3">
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
  );
}

/**
 * Bottom-right card showing DLC & Add-ons and external reference links.
 * Keeps all DLC rows expanded unless displaying every row would exceed the
 * adjacent Score Breakdown card's natural height.
 */
export function DossierDlcCard({
  game,
  dlcs,
  isLoadingDlc,
  countryCode,
  fxRates,
  maxHeightTargetRef,
}: {
  game: GameRecord;
  dlcs: DlcItem[] | undefined;
  isLoadingDlc: boolean;
  countryCode: string;
  fxRates: Record<string, number>;
  maxHeightTargetRef?: React.RefObject<HTMLDivElement | null>;
}) {
  const [userExpanded, setUserExpanded] = useState(false);
  const [collapsedCount, setCollapsedCount] = useState<number | null>(null);

  const cardRef = useRef<HTMLElement | null>(null);
  const headerRef = useRef<HTMLDivElement | null>(null);
  const theadRef = useRef<HTMLTableSectionElement | null>(null);
  const tbodyRef = useRef<HTMLTableSectionElement | null>(null);
  const linksRef = useRef<HTMLDivElement | null>(null);
  const rowHeightsRef = useRef<number[]>([]);
  const lastWidthRef = useRef<number>(0);

  const selectedCountry = getEshopCountry(countryCode);
  const safeWikipediaUrl = toSafeHttpUrl(game.wikipediaUrl);
  const safeIgdbUrl = toSafeHttpUrl(game.igdbUrl);

  useEffect(() => {
    const targetEl = maxHeightTargetRef?.current;
    const cardEl = cardRef.current;
    const tbodyEl = tbodyRef.current;
    if (!targetEl || !cardEl || !tbodyEl || isLoadingDlc || !dlcs || dlcs.length <= 1) {
      return;
    }

    const recomputeFit = () => {
      const cardWidth = cardEl.clientWidth;
      // If card width changed while collapsed, clear limit so all rows re-measure at the new wrapping width.
      if (
        lastWidthRef.current > 0 &&
        Math.abs(cardWidth - lastWidthRef.current) > 2 &&
        tbodyEl.children.length < dlcs.length
      ) {
        rowHeightsRef.current = [];
        lastWidthRef.current = 0;
        setCollapsedCount(null);
        return;
      }

      if (tbodyEl.children.length === dlcs.length) {
        lastWidthRef.current = cardWidth;
        rowHeightsRef.current = Array.from(tbodyEl.children).map(
          (row) => row.getBoundingClientRect().height
        );
      }

      if (rowHeightsRef.current.length !== dlcs.length) return;

      const scoreSection = targetEl.parentElement;
      const targetChrome = scoreSection ? getVerticalBoxPadding(scoreSection) : 34;
      const targetOuterHeight = targetEl.getBoundingClientRect().height + targetChrome;

      const cardChrome = getVerticalBoxPadding(cardEl);
      const headerH = headerRef.current?.getBoundingClientRect().height ?? 0;
      const theadH = theadRef.current?.getBoundingClientRect().height ?? 0;
      const linksH = linksRef.current?.getBoundingClientRect().height ?? 0;
      const gapCount = linksH > 0 ? 2 : 1;
      const staticChrome = cardChrome + headerH + theadH + 2 + linksH + gapCount * 12;

      const nextLimit = computeCollapsedDlcCount({
        rowHeights: rowHeightsRef.current,
        staticChromeHeight: staticChrome,
        targetHeight: targetOuterHeight,
      });
      setCollapsedCount((prev) => (prev === nextLimit ? prev : nextLimit));
    };

    const ro = new ResizeObserver(recomputeFit);
    ro.observe(targetEl);
    ro.observe(cardEl);
    ro.observe(tbodyEl);
    return () => ro.disconnect();
  }, [dlcs, isLoadingDlc, maxHeightTargetRef]);

  const visibleDlcs =
    dlcs && !userExpanded && collapsedCount !== null
      ? dlcs.slice(0, collapsedCount)
      : dlcs ?? [];
  const hiddenDlcCount = dlcs ? Math.max(0, dlcs.length - visibleDlcs.length) : 0;

  return (
    <section
      ref={cardRef}
      className="flex-1 h-full rounded-md border border-[#252a34] bg-[#15181e] p-4 flex flex-col gap-3"
    >
      <div ref={headerRef} className="flex items-center justify-between gap-2">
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
              <thead
                ref={theadRef}
                className="bg-[#1c2028] text-[#68707d] text-[10px] uppercase"
              >
                <tr>
                  <th className="py-2 px-3">Add-on</th>
                  <th className="py-2 px-3">Price</th>
                  <th className="py-2 px-3">Link</th>
                </tr>
              </thead>
              <tbody ref={tbodyRef} className="divide-y divide-[#252a34] bg-[#0e1014]">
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

          {!userExpanded && hiddenDlcCount > 0 && (
            <button
              type="button"
              onClick={() => setUserExpanded(true)}
              className="w-full py-1.5 px-3 rounded border border-[#252a34] bg-[#0e1014] hover:border-[#3c4454] text-xs font-mono text-[#9ba3b0] hover:text-[#edeff2] transition-colors"
            >
              Show {hiddenDlcCount} more add-on{hiddenDlcCount === 1 ? "" : "s"}
            </button>
          )}
          {userExpanded && collapsedCount !== null && dlcs.length > collapsedCount && (
            <button
              type="button"
              onClick={() => setUserExpanded(false)}
              className="w-full py-1.5 px-3 rounded border border-[#252a34] bg-[#0e1014] hover:border-[#3c4454] text-xs font-mono text-[#9ba3b0] hover:text-[#edeff2] transition-colors"
            >
              Show less
            </button>
          )}
        </div>
      )}

      {(safeWikipediaUrl || safeIgdbUrl) && (
        <div ref={linksRef} className="mt-auto pt-1 flex flex-wrap gap-2">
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
  );
}
