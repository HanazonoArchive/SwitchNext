import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { GameDetailView } from "@/components/game/GameDetailView";
import { getGameDetailBySlug } from "@/lib/catalog/gameLookup";
import { getSsrFxRates } from "@/lib/ssrInitialData";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const detail = await getGameDetailBySlug(slug).catch(() => null);
  if (!detail) {
    return {
      title: "Game Not Found — SwitchNext",
    };
  }
  const { game } = detail;
  const title = `${game.title} — SwitchNext`;
  const description =
    game.oneLineHook ||
    game.summary?.slice(0, 160) ||
    `Verified Nintendo Switch details, store pricing, playtime, and score breakdown for ${game.title}.`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      images: game.coverUrl ? [{ url: game.coverUrl, alt: game.title }] : undefined,
    },
  };
}

function GameLoadingFallback() {
  return (
    <div className="min-h-screen bg-[#0e1014] text-[#edeff2] p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="h-12 w-72 rounded skeleton-shimmer" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 h-96 rounded-lg border border-[#252a34] skeleton-shimmer" />
          <div className="lg:col-span-5 h-96 rounded-lg border border-[#252a34] skeleton-shimmer" />
        </div>
      </div>
    </div>
  );
}

async function GameLoader({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const [detail, initialFxRates] = await Promise.all([
    getGameDetailBySlug(slug),
    getSsrFxRates(),
  ]);

  if (!detail) {
    notFound();
  }

  return (
    <GameDetailView
      game={detail.game}
      scores={detail.scores}
      relatedGames={detail.relatedGames}
      initialFxRates={initialFxRates}
    />
  );
}

export default function GamePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <Suspense fallback={<GameLoadingFallback />}>
      <GameLoader params={params} />
    </Suspense>
  );
}
