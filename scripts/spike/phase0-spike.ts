import { config } from "dotenv";
import { getGamesAmerica, getQueriedGamesAmerica } from "nintendo-switch-eshop";

config({ path: ".env.local" });
config({ path: ".env" });

async function testUsEshop() {
  console.log("\n=== 1. US eShop (nintendo-switch-eshop) ===");
  try {
    const t0 = Date.now();
    const queried = await getQueriedGamesAmerica("Breath of the Wild", {
      hitsPerPage: 5,
    });
    console.log(
      `getQueriedGamesAmerica('Breath of the Wild'): ${queried.length} hits in ${Date.now() - t0}ms`
    );
    if (queried[0]) {
      console.log("Sample QueriedGameUS:", {
        title: queried[0].title,
        nsuid: queried[0].nsuid,
        msrp: queried[0].msrp,
        salePrice: queried[0].salePrice,
        genres: queried[0].genres,
        publishers: queried[0].publishers,
        demoNsuid: queried[0].demoNsuid,
        nsoFeatures: queried[0].nsoFeatures,
        platformCode: queried[0].platformCode,
      });
    }

    const t1 = Date.now();
    const allUs = await getGamesAmerica();
    console.log(
      `getGamesAmerica() full catalog: ${allUs.length} items in ${Date.now() - t1}ms`
    );

    const targets = ["Stardew Valley", "Dying Light", "No Man's Sky"];
    for (const target of targets) {
      const match = allUs.find((g) =>
        g.title.toLowerCase().includes(target.toLowerCase())
      );
      console.log(
        `Match [${target}]:`,
        match
          ? {
              title: match.title,
              nsuid: match.nsuid,
              msrp: match.msrp,
              salePrice: match.salePrice,
              publishers: match.publishers,
              genres: match.genres,
              url: match.url,
            }
          : "NOT FOUND"
      );
    }

    const deepDiscountSamples = allUs
      .filter(
        (g) =>
          g.msrp > 0 &&
          g.salePrice !== null &&
          g.salePrice / g.msrp <= 0.25
      )
      .slice(0, 5)
      .map((g) => ({
        title: g.title,
        msrp: g.msrp,
        salePrice: g.salePrice,
        publishers: g.publishers,
      }));
    console.log("Sample >=75% off US eShop titles:", deepDiscountSamples);

    return queried[0]?.nsuid ?? null;
  } catch (err) {
    console.error("US eShop check failed:", err);
    return null;
  }
}

async function testDirectNintendoEndpoints(sampleNsuid: string | null) {
  console.log("\n=== 2. Direct Nintendo Endpoints (Price / EU / JP) ===");
  const nsuid = sampleNsuid || "70010000000025";

  for (const [country, lang] of [
    ["US", "en"],
    ["GB", "en"],
    ["JP", "ja"],
  ]) {
    try {
      const res = await fetch(
        `https://api.ec.nintendo.com/v1/price?country=${country}&ids=${nsuid}&lang=${lang}`
      );
      const text = await res.text();
      console.log(
        `ec.nintendo price (${country}/${lang}, id=${nsuid}): HTTP ${res.status} -> ${text.slice(0, 180)}`
      );
    } catch (err) {
      console.error(`ec.nintendo price (${country}) error:`, err);
    }
  }

  try {
    const euRes = await fetch(
      "https://searching.nintendo-europe.com/en/select?q=*&fq=type:GAME%20AND%20system_type:nintendoswitch*&rows=5&wt=json"
    );
    const euText = await euRes.text();
    console.log(
      `EU Solr endpoint: HTTP ${euRes.status} -> ${euText.slice(0, 220)}`
    );
  } catch (err) {
    console.error("EU Solr error:", err);
  }

  try {
    const jpRes = await fetch(
      "https://www.nintendo.co.jp/data/software/xml/switch.xml"
    );
    const jpText = await jpRes.text();
    console.log(
      `JP switch.xml endpoint: HTTP ${jpRes.status}, bytes=${jpText.length} -> ${jpText.slice(0, 220)}`
    );
  } catch (err) {
    console.error("JP switch.xml error:", err);
  }

  try {
    const jpSearch = await fetch(
      "https://search.nintendo.jp/nintendo_soft/search.json?opt_hard%5B%5D=1_HAC&limit=5&page=1"
    );
    const jpSearchText = await jpSearch.text();
    console.log(
      `JP search.nintendo.jp endpoint: HTTP ${jpSearch.status} -> ${jpSearchText.slice(0, 220)}`
    );
  } catch (err) {
    console.error("JP search.nintendo.jp error:", err);
  }
}

async function testWikiAndWikidata() {
  console.log("\n=== 3. Wikidata SPARQL + Wikipedia REST + Pageviews ===");
  const sparql = `
    SELECT ?game ?gameLabel ?enArticle ?jaArticle ?distLabel WHERE {
      ?game wdt:P31 wd:Q7889;
            wdt:P400 wd:Q19610114.
      OPTIONAL { ?game wdt:P437 ?dist. }
      OPTIONAL {
        ?enArticle schema:about ?game;
                   schema:isPartOf <https://en.wikipedia.org/>.
      }
      OPTIONAL {
        ?jaArticle schema:about ?game;
                   schema:isPartOf <https://ja.wikipedia.org/>.
      }
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en,ja". }
    } LIMIT 5
  `;
  try {
    const wRes = await fetch(
      `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`,
      {
        headers: {
          "User-Agent": "SwitchNextPhase0Spike/0.1 (local-dev)",
          Accept: "application/sparql-results+json",
        },
      }
    );
    const wText = await wRes.text();
    console.log(`Wikidata SPARQL (Q19610114 Switch): HTTP ${wRes.status}`);
    if (wRes.ok) {
      const json = JSON.parse(wText);
      console.log("Sample Wikidata rows:", json.results?.bindings?.slice(0, 3));
    } else {
      console.log(wText.slice(0, 220));
    }
  } catch (err) {
    console.error("Wikidata SPARQL error:", err);
  }

  const wikiTitles = [
    "The_Legend_of_Zelda:_Breath_of_the_Wild",
    "Stardew_Valley",
    "Dying_Light",
    "No_Man%27s_Sky",
  ];
  for (const title of wikiTitles) {
    try {
      const sumRes = await fetch(
        `https://en.wikipedia.org/api/rest_v1/page/summary/${title}`,
        { headers: { "User-Agent": "SwitchNextPhase0Spike/0.1" } }
      );
      const sumJson = sumRes.ok ? await sumRes.json() : null;
      const pvRes = await fetch(
        `https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/${title}/monthly/2026100100/2026103100`,
        { headers: { "User-Agent": "SwitchNextPhase0Spike/0.1" } }
      );
      const pvJson = pvRes.ok ? await pvRes.json() : null;
      console.log(`Wiki [${title}]:`, {
        summaryStatus: sumRes.status,
        extractPreview: sumJson?.extract?.slice(0, 90),
        pageviewsOct2026: pvJson?.items?.[0]?.views ?? `HTTP ${pvRes.status}`,
      });
    } catch (err) {
      console.error(`Wiki [${title}] error:`, err);
    }
  }
}

async function testIgdb() {
  console.log("\n=== 4. IGDB API v4 ===");
  const clientId = process.env.IGDB_CLIENT_ID;
  const clientSecret = process.env.IGDB_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    console.log("IGDB skipped (IGDB_CLIENT_ID / IGDB_CLIENT_SECRET not set in .env.local).");
    return;
  }
  const tokenRes = await fetch(
    `https://id.twitch.tv/oauth2/token?client_id=${clientId}&client_secret=${clientSecret}&grant_type=client_credentials`,
    { method: "POST" }
  );
  if (!tokenRes.ok) {
    console.error("IGDB token fetch failed:", tokenRes.status, await tokenRes.text());
    return;
  }
  const { access_token } = (await tokenRes.json()) as { access_token: string };
  const gamesRes = await fetch("https://api.igdb.com/v4/games", {
    method: "POST",
    headers: {
      "Client-ID": clientId,
      Authorization: `Bearer ${access_token}`,
      "Content-Type": "text/plain",
    },
    body: `fields name,aggregated_rating,aggregated_rating_count,rating,rating_count,genres.name,themes.name,keywords.name,similar_games,first_release_date,cover.image_id; where platforms = (130) & aggregated_rating_count > 5; sort aggregated_rating desc; limit 5;`,
  });
  console.log("IGDB games HTTP:", gamesRes.status);
  console.log(await gamesRes.json());
}

async function main() {
  const nsuid = await testUsEshop();
  await testDirectNintendoEndpoints(nsuid);
  await testWikiAndWikidata();
  await testIgdb();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
