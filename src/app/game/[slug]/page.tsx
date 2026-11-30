import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { LoadingScreen } from "@/components/LoadingScreen";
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
    <LoadingScreen
      fullScreen
      label="Loading game dossier..."
      detail="Fetching verified reviews, storefront offers, and related games"
    />
  );
}

async function GameLoader({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  await connection();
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
