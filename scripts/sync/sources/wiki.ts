export interface WikiMatch {
  wikidataQid: string | null;
  enTitle: string | null;
  jaTitle: string | null;
  enUrl: string | null;
  summary: string | null;
  pageviews30d: number;
  hasPhysicalDist: boolean;
}

export interface ParsedWikiMetadata {
  title: string;
  summary: string | null;
  url: string;
  criticScore: number | null;
  criticCount: number;
  firstReleaseYear: number | null;
  genres: string[];
  gameModes: string[];
  pageviews30d: number;
}

const USER_AGENT = "SwitchNextBot/1.0 (https://github.com/switchnext)";

export async function fetchWikidataSwitchIndex(
  limit = 7500
): Promise<
  Map<
    string,
    {
      qid: string;
      enSlug: string | null;
      jaTitle: string | null;
      hasPhysical: boolean;
    }
  >
> {
  const sparql = `
    SELECT ?game ?gameLabel ?enArticle ?jaTitle ?dist WHERE {
      ?game wdt:P31 wd:Q7889;
            wdt:P400 wd:Q19610114.
      OPTIONAL { ?game wdt:P437 ?dist. }
      OPTIONAL {
        ?enArticle schema:about ?game;
                   schema:isPartOf <https://en.wikipedia.org/>.
      }
      OPTIONAL {
        ?jaArticle schema:about ?game;
                   schema:isPartOf <https://ja.wikipedia.org/>;
                   schema:name ?jaTitle.
      }
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
    } LIMIT ${limit}
  `;
  const map = new Map<
    string,
    { qid: string; enSlug: string | null; jaTitle: string | null; hasPhysical: boolean }
  >();

  try {
    const res = await fetch(
      `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`,
      {
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "application/sparql-results+json",
        },
        signal: AbortSignal.timeout(25000),
      }
    );
    if (!res.ok) return map;
    const json = (await res.json()) as {
      results?: {
        bindings?: Array<{
          game?: { value: string };
          gameLabel?: { value: string };
          enArticle?: { value: string };
          jaTitle?: { value: string };
          dist?: { value: string };
        }>;
      };
    };

    for (const row of json.results?.bindings ?? []) {
      const label = row.gameLabel?.value?.toLowerCase().trim();
      const qid = row.game?.value.split("/").pop() ?? "";
      if (!label || !qid || /^q\d+$/.test(label)) continue;

      const enSlug = row.enArticle?.value
        ? decodeURIComponent(row.enArticle.value.split("/wiki/").pop() || "")
        : null;
      const distId = row.dist?.value.split("/").pop() ?? "";
      const hasPhysical = distId !== "Q7893070" && distId !== "";

      const prev = map.get(label);
      map.set(label, {
        qid,
        enSlug: enSlug ?? prev?.enSlug ?? null,
        jaTitle: row.jaTitle?.value ?? prev?.jaTitle ?? null,
        hasPhysical: Boolean(prev?.hasPhysical || hasPhysical),
      });
    }
  } catch (err) {
    console.warn("[Wikidata] Non-fatal fetch warning:", err);
  }

  return map;
}

function cleanWikiMarkup(raw: string): string {
  return raw
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, " ")
    .replace(/<ref[^/]*\/>/gi, " ")
    .replace(/\{\{efn\|([^}]+)\}\}/gi, " $1 ")
    .replace(/\[\[(?:[^|\]]+\|)?([^\]]+)\]\]/g, "$1")
    .replace(/<br\s*\/?>/gi, ", ")
    .replace(/\{\{[^}]+\}\}/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseWikipediaTemplates(wikitext: string): {
  criticScore: number | null;
  criticCount: number;
  firstReleaseYear: number | null;
  genres: string[];
  gameModes: string[];
} {
  let criticScore: number | null = null;
  let criticCount = 0;

  // 1. Parse {{Video game reviews ...}}
  const revMatch = wikitext.match(/\{\{Video game reviews[\s\S]*?\n\}\}/i);
  if (revMatch) {
    const block = revMatch[0];
    const mcLine = block.match(/\|\s*MC\s*=([^\n]+)/i)?.[1] ?? "";
    const ocLine = block.match(/\|\s*OC\s*=([^\n]+)/i)?.[1] ?? "";
    const famLine = block.match(/\|\s*Fam\s*=([^\n]+)/i)?.[1] ?? "";

    // Look for Nintendo Switch-specific Metacritic first, e.g. "NS: 93/100" or "(NS) 93/100"
    const nsMc = mcLine.match(/(?:NS|Switch)\s*\)?:?\s*(\d{2,3})\/100/i);
    if (nsMc) {
      criticScore = Number(nsMc[1]);
    } else {
      const allMc = Array.from(mcLine.matchAll(/(\d{2,3})\/100/g)).map((m) =>
        Number(m[1])
      );
      if (allMc.length > 0) {
        criticScore = Math.round(
          allMc.reduce((a, b) => a + b, 0) / allMc.length
        );
      }
    }

    // Fallback to OpenCritic score if no Metacritic score found (e.g. "OC = 88/100" or "88%")
    if (criticScore === null && ocLine) {
      const ocNum = ocLine.match(/(\d{2,3})\s*(?:\/100|%)/);
      if (ocNum && !ocLine.toLowerCase().includes("recommend")) {
        criticScore = Number(ocNum[1]);
      }
    }

    // Fallback to Famitsu 40-point score (great for JP-exclusive games!)
    if (criticScore === null && famLine) {
      const fourTens = Array.from(famLine.matchAll(/(\d{1,2})\/10/g)).map((m) =>
        Number(m[1])
      );
      if (fourTens.length === 4) {
        const sum40 = fourTens.reduce((a, b) => a + b, 0);
        criticScore = Math.round((sum40 / 40) * 100);
      } else {
        const out40 = famLine.match(/(\d{2})\/40/);
        if (out40) {
          criticScore = Math.round((Number(out40[1]) / 40) * 100);
        }
      }
    }

    // Extract explicit review count if mentioned, e.g. "Based on 109 reviews"
    const countMatches = Array.from(
      (mcLine + " " + ocLine).matchAll(/(\d{1,3})\s+reviews/gi)
    ).map((m) => Number(m[1]));
    if (countMatches.length > 0) {
      criticCount = Math.max(...countMatches);
    } else if (criticScore !== null) {
      // Conservative count when Wikipedia cites MC/OC/Fam without exact count
      criticCount = 15;
    }
  }

  // 2. Parse {{Infobox video game ...}}
  let firstReleaseYear: number | null = null;
  const genres: string[] = [];
  const gameModes: string[] = [];

  const infoboxMatch = wikitext.match(/\{\{Infobox video game[\s\S]*?\n\}\}/i);
  if (infoboxMatch) {
    const box = infoboxMatch[0];
    const relBlock = box.match(/\|\s*released\s*=([\s\S]*?)(?=\n\s*\||\n\}\})/i)?.[1] ?? "";
    const years = Array.from(relBlock.matchAll(/\b(19[7-9]\d|20[0-2]\d)\b/g)).map(
      (m) => Number(m[1])
    );
    if (years.length > 0) {
      firstReleaseYear = Math.min(...years);
    }

    const genreBlock = box.match(/\|\s*genre\s*=([^\n]+)/i)?.[1];
    if (genreBlock) {
      const cleaned = cleanWikiMarkup(genreBlock);
      for (const part of cleaned.split(/[,/]/)) {
        const g = part.trim();
        if (g.length > 2 && g.length < 30) genres.push(g);
      }
    }

    const modeBlock = box.match(/\|\s*modes?\s*=([^\n]+)/i)?.[1];
    if (modeBlock) {
      const cleaned = cleanWikiMarkup(modeBlock).toLowerCase();
      if (cleaned.includes("single")) gameModes.push("Single player");
      if (cleaned.includes("multiplayer")) gameModes.push("Multiplayer");
      if (cleaned.includes("co-op") || cleaned.includes("cooperative")) {
        gameModes.push("Co-operative");
      }
    }
  }

  return {
    criticScore,
    criticCount,
    firstReleaseYear,
    genres: genres.slice(0, 4),
    gameModes,
  };
}

export async function fetchWikipediaBatchDetails(
  articleSlugs: string[]
): Promise<Map<string, ParsedWikiMetadata>> {
  const results = new Map<string, ParsedWikiMetadata>();
  const unique = Array.from(
    new Set(
      articleSlugs
        .map((s) => {
          try {
            return decodeURIComponent(s).replace(/_/g, " ").trim();
          } catch {
            return s.replace(/_/g, " ").trim();
          }
        })
        .filter(Boolean)
    )
  );

  // Batch MediaWiki API in chunks of 25 titles
  for (let i = 0; i < unique.length; i += 25) {
    const chunk = unique.slice(i, i + 25);
    try {
      const url = `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(
        chunk.join("|")
      )}&prop=revisions|extracts&rvprop=content&rvslots=main&exintro=1&explaintext=1&redirects=1&format=json`;
      const res = await fetch(url, {
        headers: { "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) continue;
      const json = (await res.json()) as {
        query?: {
          redirects?: Array<{ from: string; to: string }>;
          pages?: Record<
            string,
            {
              title?: string;
              missing?: string;
              extract?: string;
              revisions?: Array<{
                slots?: { main?: { "*"?: string } };
              }>;
            }
          >;
        };
      };

      const redirectFromTo = new Map<string, string>();
      for (const r of json.query?.redirects ?? []) {
        redirectFromTo.set(r.to.toLowerCase(), r.from.toLowerCase());
      }

      for (const page of Object.values(json.query?.pages ?? {})) {
        if (!page.title || page.missing !== undefined) continue;
        const wikitext = page.revisions?.[0]?.slots?.main?.["*"] || "";
        const parsed = parseWikipediaTemplates(wikitext);
        const encoded = encodeURIComponent(page.title.replace(/\s+/g, "_"));

        const entry: ParsedWikiMetadata = {
          title: page.title,
          summary: page.extract ? page.extract.slice(0, 500) : null,
          url: `https://en.wikipedia.org/wiki/${encoded}`,
          ...parsed,
          pageviews30d: 0,
        };
        results.set(page.title.toLowerCase(), entry);
        const origKey = redirectFromTo.get(page.title.toLowerCase());
        if (origKey) results.set(origKey, entry);
      }
    } catch {
      // non-fatal per chunk
    }
  }

  return results;
}

export async function fetchWikipediaStats(articleSlug: string): Promise<{
  summary: string | null;
  url: string | null;
  pageviews30d: number;
}> {
  let cleanTitle = articleSlug;
  try {
    cleanTitle = decodeURIComponent(articleSlug);
  } catch {
    cleanTitle = articleSlug;
  }
  const encoded = encodeURIComponent(cleanTitle.replace(/\s+/g, "_"));
  let summary: string | null = null;
  let url: string | null = `https://en.wikipedia.org/wiki/${encoded}`;
  let pageviews30d = 0;

  try {
    const sumRes = await fetch(
      `https://en.wikipedia.org/api/rest_v1/page/summary/${encoded}`,
      { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(7000) }
    );
    if (sumRes.ok) {
      const json = (await sumRes.json()) as {
        extract?: string;
        content_urls?: { desktop?: { page?: string } };
      };
      summary = json.extract ?? null;
      url = json.content_urls?.desktop?.page ?? url;
    }
  } catch {
    // non-fatal
  }

  try {
    const now = new Date();
    const prevMonthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0));
    const prevMonthStart = new Date(
      Date.UTC(prevMonthEnd.getUTCFullYear(), prevMonthEnd.getUTCMonth(), 1)
    );
    const fmt = (d: Date) =>
      `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(
        d.getUTCDate()
      ).padStart(2, "0")}00`;

    const pvRes = await fetch(
      `https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/${encoded}/monthly/${fmt(
        prevMonthStart
      )}/${fmt(prevMonthEnd)}`,
      { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(7000) }
    );
    if (pvRes.ok) {
      const pvJson = (await pvRes.json()) as { items?: Array<{ views?: number }> };
      pageviews30d = pvJson.items?.[0]?.views ?? 0;
    }
  } catch {
    // non-fatal
  }

  return { summary, url, pageviews30d };
}
