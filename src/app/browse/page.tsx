import { Suspense } from "react";
import type { Metadata } from "next";
import { isDatabaseConfigured } from "@/db/client";
import { DiscoverySkeleton } from "@/components/SkeletonCards";
import { BrowseView } from "@/components/browse/BrowseView";
import { executeDiscoverRequest } from "@/lib/discoverService";
import { parseBrowseSearchParams } from "@/lib/navigation/browseParams";
import { getSsrFxRates } from "@/lib/ssrInitialData";
import { PAGE_SIZE } from "@/lib/storage/catalogConstants";

export const metadata: Metadata = {
  title: "Browse Switch Catalog — SwitchNext",
  description:
    "Filter, search, and paginate verified Nintendo Switch and Switch 2 games by score, price, playtime, physical availability, and region.",
};

function BrowseLoadingFallback() {
  return (
    <div className="min-h-screen bg-[#0e1014] text-[#edeff2] p-6">
      <div className="max-w-7xl mx-auto">
        <DiscoverySkeleton viewMode="tile" />
      </div>
    </div>
  );
}

async function BrowseContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const resolved = await searchParams;
  const urlState = parseBrowseSearchParams(resolved);
  const fxPromise = getSsrFxRates();
  const dataPromise =
    isDatabaseConfigured() && !(urlState.filters.prompt ?? "").trim()
      ? executeDiscoverRequest({
          filters: urlState.filters,
          library: [],
          sortBy: urlState.sortBy,
          page: urlState.page,
          pageSize: PAGE_SIZE,
          includeShelves: false,
        }).catch(() => null)
      : Promise.resolve(null);

  const [initialData, initialFxRates] = await Promise.all([
    dataPromise,
    fxPromise,
  ]);

  return (
    <BrowseView
      initialUrlState={urlState}
      initialData={initialData}
      initialFxRates={initialFxRates}
    />
  );
}

export default function BrowsePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense fallback={<BrowseLoadingFallback />}>
      <BrowseContent searchParams={searchParams} />
    </Suspense>
  );
}
