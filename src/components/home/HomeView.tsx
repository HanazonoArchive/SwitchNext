"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  ArrowRight,
  Compass,
  Gem,
  Sparkles,
  Tag,
  Trophy,
} from "lucide-react";
import { OnboardingQuiz } from "@/components/OnboardingQuiz";
import { OverlayScrollArea } from "@/components/OverlayScroll";
import { ShelfCarousel } from "@/components/ShelfCarousel";
import { LoadingScreen } from "@/components/LoadingScreen";
import { AppHeader } from "@/components/layout/AppHeader";
import { useDiscoverCatalog } from "@/hooks/useDiscoverCatalog";
import { useFxRates } from "@/hooks/useFxRates";
import { useUserStores } from "@/hooks/useUserStores";
import type { FxRatesResponse } from "@/lib/fxService";
import { buildBrowseUrl, buildGameUrl } from "@/lib/navigation/browseParams";
import { DEFAULT_FILTERS } from "@/lib/storage/catalogConstants";
import type { DiscoverFilters, DiscoverResponse } from "@/lib/types";

const QUICK_EXPLORE_LINKS = [
  {
    label: "All Ranked Games",
    hint: "Full catalog with zero shelf overlap",
    href: buildBrowseUrl({ filters: { ...DEFAULT_FILTERS, mode: "balanced" } }),
    Icon: Compass,
  },
  {
    label: "Best Value & Sales",
    hint: "Active eShop deals excluding spam",
    href: buildBrowseUrl({ filters: { ...DEFAULT_FILTERS, mode: "on_sale" } }),
    Icon: Tag,
  },
  {
    label: "Top Rated",
    hint: "Critics & players 80+ score tier",
    href: buildBrowseUrl({ filters: { ...DEFAULT_FILTERS, mode: "top_rated" } }),
    Icon: Trophy,
  },
  {
    label: "Hidden Gems",
    hint: "Underrated cult Switch standouts",
    href: buildBrowseUrl({ filters: { ...DEFAULT_FILTERS, mode: "hidden_gems" } }),
    Icon: Gem,
  },
  {
    label: "Switch 2 Editions",
    hint: "Enhanced & Switch 2 lineup",
    href: buildBrowseUrl({ filters: { ...DEFAULT_FILTERS, consoleTarget: "switch2" } }),
    Icon: Sparkles,
  },
];

export function HomeView({
  initialData = null,
  initialFxRates = null,
}: {
  initialData?: DiscoverResponse | null;
  initialFxRates?: FxRatesResponse | null;
}) {
  const router = useRouter();
  const {
    isMounted,
    library,
    prefs,
    lovedCount,
    libraryStatusMap,
    setLibraryStatus,
    toggleQuickLove,
    setCountryCode,
  } = useUserStores();
  const fxRates = useFxRates(initialFxRates);

  const [starterVibes, setStarterVibes] = useState<string[]>([]);
  const [quizDismissed, setQuizDismissed] = useState(false);

  const homeFilters = useMemo<DiscoverFilters>(
    () => ({
      ...DEFAULT_FILTERS,
      starterVibes,
    }),
    [starterVibes]
  );

  const { data, loading, errorMsg, visibleShelves } = useDiscoverCatalog({
    filters: homeFilters,
    library,
    sortBy: "recommended",
    page: 1,
    refreshNonce: 0,
    includeShelves: true,
    initialData,
  });

  const totalCatalogCount = data?.meta.totalEligible ?? 0;

  return (
    <div className="min-h-screen flex flex-col bg-[#0e1014] text-[#edeff2]">
      <AppHeader
        activeTab="home"
        libraryCount={library.length}
        lovedCount={lovedCount}
        countryCode={prefs.countryCode}
        onChangeCountryCode={setCountryCode}
      />

      <OverlayScrollArea className="flex-1" scrollClassName="p-4 lg:p-6">
        <main className="max-w-7xl mx-auto space-y-8">
          <section className="rounded-lg border border-[#252a34] bg-[#15181e]/70 p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <span className="inline-block text-[11px] font-mono uppercase tracking-wider text-[#c94a43]">
                  Curated Discovery
                </span>
                <h1 className="text-lg sm:text-xl font-semibold tracking-tight text-[#edeff2]">
                  {library.length > 0
                    ? "Picks Calibrated From Your Library"
                    : "Standout Switch & Switch 2 Highlights"}
                </h1>
                <p className="text-xs text-[#9ba3b0]">
                  Hand-picked carousels updated from verified eShop pricing, review consensus, and your saved taste.
                </p>
              </div>
              <Link
                href="/browse"
                className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded text-xs font-medium bg-[#c94a43] hover:bg-[#b53e38] text-white transition-colors self-start sm:self-auto"
              >
                Open Full Browser <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
              {QUICK_EXPLORE_LINKS.map(({ label, hint, href, Icon }) => (
                <Link
                  key={href}
                  href={href}
                  className="group p-2.5 rounded border border-[#252a34] bg-[#0e1014]/80 hover:border-[#3c4454] hover:bg-[#15181e] transition-colors space-y-1"
                >
                  <div className="flex items-center justify-between text-xs font-medium text-[#edeff2] group-hover:text-white">
                    <span className="truncate">{label}</span>
                    <Icon className="w-3.5 h-3.5 text-[#c94a43] shrink-0" />
                  </div>
                  <p className="text-[11px] text-[#68707d] line-clamp-1">{hint}</p>
                </Link>
              ))}
            </div>
          </section>

          <div className="space-y-2">
            <OnboardingQuiz
              visible={isMounted && library.length === 0 && !quizDismissed}
              isMounted={isMounted}
              starterVibes={starterVibes}
              lovedCount={lovedCount}
              libraryStatusMap={libraryStatusMap}
              onUpdateVibes={(next) => setStarterVibes(next.slice(0, 8))}
              onToggleLove={toggleQuickLove}
              onStartNow={() => router.push("/library")}
              onDismiss={() => setQuizDismissed(true)}
              onReopen={() => setQuizDismissed(false)}
            />
            {starterVibes.length > 0 && (
              <div className="flex justify-end">
                <Link
                  href={buildBrowseUrl({
                    filters: { ...DEFAULT_FILTERS, starterVibes },
                  })}
                  className="inline-flex items-center gap-1 text-xs text-[#c94a43] hover:underline"
                >
                  Browse all games matching this mood{" "}
                  <ArrowRight className="w-3 h-3" />
                </Link>
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="p-3 rounded border border-[#c94a43]/50 bg-[#c94a43]/10 text-xs text-[#edeff2]">
              {errorMsg}
            </div>
          )}

          {loading && visibleShelves.length === 0 ? (
            <LoadingScreen
              label="Loading For You picks..."
              detail={
                library.length > 0
                  ? "Tailoring recommendations from your library"
                  : "Curating verified Switch & Switch 2 highlights"
              }
            />
          ) : (
            <div className="space-y-8">
              {visibleShelves.map((shelf) => (
                <ShelfCarousel
                  key={shelf.name}
                  title={shelf.name}
                  subtitle={shelf.subtitle}
                  picks={shelf.picks}
                  showMatchBadge={false}
                  countryCode={prefs.countryCode}
                  fxRates={fxRates}
                  onSelect={(game) => router.push(buildGameUrl(game.slug))}
                  onLibraryAction={setLibraryStatus}
                />
              ))}
            </div>
          )}

          <section className="rounded-lg border border-[#252a34] bg-[#15181e]/50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-medium text-[#edeff2]">
                Ready to browse games?
              </h2>
              <p className="text-xs text-[#68707d]">
                {totalCatalogCount > 0
                  ? `Explore ${totalCatalogCount.toLocaleString()} verified Nintendo Switch & Switch 2 titles with filters, deals, and sorting.`
                  : "Explore verified Nintendo Switch & Switch 2 games with filters, deals, and sorting."}
              </p>
            </div>
            <Link
              href="/browse"
              className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded border border-[#252a34] bg-[#1c2028] hover:border-[#3c4454] text-xs font-medium text-[#edeff2] transition-colors"
            >
              Browse Games <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </section>
        </main>
      </OverlayScrollArea>
    </div>
  );
}
