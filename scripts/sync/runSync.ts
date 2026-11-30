import { config } from "dotenv";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { prewarmDefaultDiscoverCache } from "../../src/lib/prewarmCache";
import { sanitizeEnglishTags } from "../../src/lib/tags";
import {
  preloadExistingEnrichments,
  upsertSyncedCatalogToDb,
} from "./dbUpsert";
import {
  mergeRawSources,
  runDeepSeekBatchAudit,
  scoreMergedCandidates,
} from "./enrichAndScore";
import {
  fetchDailyFxRates,
  fetchEuEshopCatalog,
  fetchJpEshopCatalog,
  fetchUsEshopCatalog,
} from "./sources/eshop";
import { fetchIgdbCatalog } from "./sources/igdb";
import { fetchRawgSwitchCatalog } from "./sources/rawg";
import {
  fetchWikidataSwitchIndex,
  fetchWikipediaBatchDetails,
  fetchWikipediaStats,
} from "./sources/wiki";

config({ path: ".env.local" });
config({ path: ".env" });

function parseArgs() {
  const args = process.argv.slice(2);
  const limitArg = args.find((a) => a.startsWith("--limit="));
  const limit = limitArg ? Number(limitArg.split("=")[1]) : 2500;
  const exportSeed = args.includes("--export-seed");
  const skipDeepSeek = args.includes("--skip-deepseek");
  return { limit, exportSeed, skipDeepSeek };
}

async function main() {
  const { limit, exportSeed, skipDeepSeek } = parseArgs();
  console.log(`[Sync] Starting SwitchNext ingestion (limit=${limit})...`);

  const fx = await fetchDailyFxRates();
  const [igdbRes, usItems, euItems, jpItems, wikiIndex, rawgMap] =
    await Promise.all([
      fetchIgdbCatalog({ limit }),
      fetchUsEshopCatalog(fx, Math.max(limit, 7000)),
      fetchEuEshopCatalog(fx, Math.max(limit, 4000)),
      fetchJpEshopCatalog(fx, Math.min(limit, 1000)),
      fetchWikidataSwitchIndex(7500),
      fetchRawgSwitchCatalog(12),
    ]);

  console.log(
    `[Sync] Fetched IGDB=${igdbRes.games.length}, US=${usItems.length}, EU=${euItems.length}, JP=${jpItems.length}, Wiki=${wikiIndex.size}, RAWG=${rawgMap.size}`
  );

  const merged = mergeRawSources({
    igdbGames: igdbRes.games,
    timeToBeats: igdbRes.timeToBeats,
    eshopItems: [...usItems, ...euItems, ...jpItems],
    wikiIndex,
  });

  const wikiSlugs = merged
    .map((m) => m.wikipediaTitle)
    .filter((t): t is string => Boolean(t))
    .slice(0, 400);
  const wikiBatch = await fetchWikipediaBatchDetails(wikiSlugs);

  for (const cand of merged) {
    if (cand.wikipediaTitle) {
      const slugKey = cand.wikipediaTitle.replace(/_/g, " ").toLowerCase();
      const details = wikiBatch.get(slugKey);
      if (details) {
        if (cand.criticScore == null && details.criticScore != null) {
          cand.criticScore = details.criticScore;
          cand.criticCount = Math.max(cand.criticCount, details.criticCount);
        }
        if (details.firstReleaseYear != null) {
          cand.firstReleaseYear =
            cand.firstReleaseYear == null
              ? details.firstReleaseYear
              : Math.min(cand.firstReleaseYear, details.firstReleaseYear);
        }
        if (cand.genres.length === 0 && details.genres.length > 0) {
          cand.genres = sanitizeEnglishTags(details.genres);
        }
        if (cand.gameModes.length === 0 && details.gameModes.length > 0) {
          cand.gameModes = sanitizeEnglishTags(details.gameModes);
        }
        if (details.summary) cand.summary = details.summary;
        cand.wikipediaUrl = details.url;
      }
    }

    const rawg = rawgMap.get(cand.normalizedTitle);
    if (rawg) {
      if (cand.criticScore == null && rawg.metacritic != null) {
        cand.criticScore = rawg.metacritic;
        cand.criticCount = Math.max(cand.criticCount, 18);
      }
      if (cand.userScore == null && rawg.rating > 0 && rawg.ratings_count > 0) {
        cand.userScore = Number((rawg.rating * 20).toFixed(1));
        cand.userCount = rawg.ratings_count;
      }
      if (cand.hltbMainH == null && rawg.playtime > 0) {
        cand.hltbMainH = rawg.playtime;
      }
      if (cand.keywords.length === 0 && rawg.tags.length > 0) {
        cand.keywords = sanitizeEnglishTags(rawg.tags.map((t) => t.name)).slice(
          0,
          10
        );
      }
    }
  }

  const wikiViewTargets = merged.filter((m) => m.wikipediaTitle).slice(0, 150);
  for (let i = 0; i < wikiViewTargets.length; i += 10) {
    const chunk = wikiViewTargets.slice(i, i + 10);
    await Promise.all(
      chunk.map(async (cand) => {
        if (!cand.wikipediaTitle) return;
        const stats = await fetchWikipediaStats(cand.wikipediaTitle);
        cand.wikiPageviews30d = stats.pageviews30d;
        if (stats.url) cand.wikipediaUrl = stats.url;
        if (!cand.summary && stats.summary) cand.summary = stats.summary;
      })
    );
  }

  await preloadExistingEnrichments(merged);

  if (!skipDeepSeek) {
    await runDeepSeekBatchAudit(merged, 8);
  }

  const enrichedAtBySlug = new Map<string, Date>();
  for (const m of merged) {
    if (m.enrichedAt) enrichedAtBySlug.set(m.slug, m.enrichedAt);
  }

  const { games: scoredGames, publishers: pubMap } =
    scoreMergedCandidates(merged);
  console.log(
    `[Sync] Scored ${scoredGames.length} games across ${pubMap.size} publishers.`
  );

  if (exportSeed) {
    const outPath = resolve(process.cwd(), "src/data/live-snapshot.json");
    writeFileSync(
      outPath,
      JSON.stringify(scoredGames.slice(0, 120), null, 2),
      "utf8"
    );
    console.log(`[Sync] Exported snapshot to ${outPath}`);
  }

  await upsertSyncedCatalogToDb({
    scoredGames,
    pubMap,
    enrichedAtBySlug,
    cursorUpdatedAt: igdbRes.maxUpdatedAt,
    fx,
    regionCounts: {
      US: usItems.length,
      EU: euItems.length,
      JP: jpItems.length,
    },
    isFullSync: limit >= 1500,
  });

  const warmedCount = await prewarmDefaultDiscoverCache({
    skipAiShelves: skipDeepSeek,
  });
  console.log(`[Sync] Prewarmed ${warmedCount} default discover cache entries.`);
}

main().catch((err) => {
  console.error("[Sync] Fatal error:", err);
  process.exit(1);
});
