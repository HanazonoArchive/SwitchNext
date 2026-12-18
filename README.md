<div align="center">

**Live App: [https://switchnext.vercel.app](https://switchnext.vercel.app)**

<img src="docs/images/switchnext-logo.jpg" alt="SwitchNext Logo" width="116" />

# SwitchNext

**An independent fan-made Nintendo Switch & Switch 2 game finder covering over 10,800 games across the US, EU, and JP eShops, powered by Bayesian quality scoring and library-aware ranking.**

[![Live Demo](https://img.shields.io/badge/Live_Demo-switchnext.vercel.app-c94a43?style=flat-square)](https://switchnext.vercel.app)
[![Next.js 16](https://img.shields.io/badge/Next.js-16.4-0e1014?style=flat-square&logo=next.js&logoColor=edeff2)](https://nextjs.org)
[![React 19](https://img.shields.io/badge/React-19.3-0e1014?style=flat-square&logo=react&logoColor=61dafb)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-0e1014?style=flat-square&logo=typescript&logoColor=3178c6)](https://www.typescriptlang.org)
[![Tailwind CSS 4](https://img.shields.io/badge/Tailwind_CSS-4-0e1014?style=flat-square&logo=tailwindcss&logoColor=38bdf8)](https://tailwindcss.com)
[![Neon Postgres](https://img.shields.io/badge/Neon-Postgres_%2B_Drizzle-0e1014?style=flat-square&logo=postgresql&logoColor=3fb978)](https://neon.tech)

</div>

> **Fan Project:** SwitchNext is an independent fan project and is not affiliated with, endorsed by, or connected to Nintendo. All game titles, artwork, and trademarks belong to their respective owners.

---

<p align="center">
  <img src="docs/images/discovery-overview.png" alt="SwitchNext Discovery Workspace — Balanced Mode with Curated Shelves and Tile Grid" width="100%" />
</p>

## Why SwitchNext?

Browsing over 10,800 Switch & Switch 2 eShop releases makes it hard to tell well-received games apart from discount-spam bundles and cloud-only ports. **SwitchNext** combines official regional Nintendo eShop catalogs (US, EU, JP), critic and player scores, playtime estimates, and empirical-Bayes publisher legitimacy scoring in one discovery workspace.

### Core Capabilities

- **Quality & Legitimacy Filtering** — Filters out discount-spam releases, clone titles, and low-quality storefront entries while surfacing lesser-known titles via empirical-Bayes scoring and MMR diversity re-ranking.
- **Multi-Mode Discovery** — Browse across **12 discovery modes** (`All`, `Balanced`, `Top Rated`, `New Releases`, `Hidden Gems`, `Best Value & Sales`, `Under 20h`, `Co-op & Party`, `Free Demos`, `Physical`, `Switch 2`, and `Imports & Niche`), **9 sort orders**, and **3 layouts** (`Tile`, `List`, `Detailed`).
- **49 Dedicated-eShop Currencies with Live FX** — View prices in USD (`$`) by default or switch instantaneously across **49 official regional eShop countries** backed by live exchange rates (`/api/fx`) with 6-hour caching and bundled fallbacks.
- **Inline Searchable Multi-Genre & Hardware Filters** — Filter across Switch 1 / Switch 2 compatibility, multi-select genres with inline search, release origin (modern originals, remasters, retro), production scale, English language support, physical/digital format, budget cap, max completion time, and minimum score.
- **Deep Decision Dossier** — Click any game to inspect editorial verdicts, rating meters, regional pricing offers, performance/upgrade notes, full genre/mechanics tags, Japanese-to-English verdict translation (`/api/translate`), and live DLC lookup (`/api/dlc`).
- **Library-Driven Personalization** — Tag games as **Loved**, **Own It**, or **Skip** in your local `My Library` drawer to tune taste vectors, suppress owned series or delisted duplicates, and export/import your collection as JSON.

---

## Interface Walkthrough

### Detailed View & Searchable Multi-Genre Filter
Switch to the 2-column **Detailed** layout for editorial summaries, tags, playtime, and English support badges at a glance, while expanding the non-overlay **Genres** multi-select checklist inline inside the sidebar.

<p align="center">
  <img src="docs/images/detailed-and-genres.png" alt="SwitchNext Detailed Layout and Inline Multi-Genre Selector" width="100%" />
</p>

### Game Decision Dossier
Every card opens a focused **Decision Dossier** panel presenting publisher legitimacy, critic/player ratings, playstyle tags, synthesized verdicts, regional storefront comparison, and live eShop DLC listings.

<p align="center">
  <img src="docs/images/decision-dossier.png" alt="SwitchNext Decision Dossier Drawer" width="100%" />
</p>

### Personal Library & Taste Calibration
Mark games you **Loved**, **Own**, or want to **Skip** using card quick-actions or the searchable `My Library` catalog drawer. Preferences persist locally and support one-click JSON export/import.

<p align="center">
  <img src="docs/images/my-library-drawer.png" alt="SwitchNext My Library Drawer" width="100%" />
</p>

---

## Architecture & Folder Structure

SwitchNext is structured by domain responsibility across UI presentation, React hooks, client stores, server retrieval/ranking, and multi-source sync pipelines:

```text
├── docs/images/                     # Logo and README documentation screenshots
├── scripts/
│   ├── spike/phase0-spike.ts        # Initial data validation script
│   └── sync/
│       ├── runSync.ts               # Sync CLI orchestrator
│       ├── sources/                 # Official eShop (US/EU/JP), IGDB, RAWG, Wiki & FX fetchers
│       ├── sourceMerger.ts          # Cross-region & metadata deduplication/merging
│       ├── candidateScorer.ts       # Bayesian quality, hidden gem Z-scores & publisher legitimacy
│       ├── deepseekAudit.ts         # Optional LLM editorial hook & safety enrichment
│       ├── antiSlop.ts              # Shovelware & discount-spam heuristics
│       └── dbUpsert.ts              # Transactional Neon Postgres upsert & enrichment reuse
└── src/
    ├── app/
    │   ├── layout.tsx               # Root document shell ("SwitchNext")
    │   ├── page.tsx                 # Discovery entry page
    │   └── api/
    │       ├── discover/            # Ranked catalog search, filtering & curated shelves
    │       ├── dlc/                 # Regional eShop DLC resolver with persistent cache
    │       ├── fx/                  # Live USD FX rates across 49 eShop currencies
    │       ├── games/               # Direct Postgres catalog lookup endpoint
    │       └── translate/           # On-demand Japanese-to-English summary/verdict translation
    ├── components/
    │   ├── SwitchNextApp.tsx        # Top-level workspace composition
    │   ├── layout/                  # AppHeader, FilterSidebar
    │   ├── discovery/               # ModeToolbar, SearchStatusBar, CatalogResultsView, PaginationBar
    │   ├── cards/                   # GameCardTile, GameCardList, GameCardDetailed, LazyCoverImage
    │   ├── controls/                # MultiGenreSelect, CurrencyCountrySelect, StyledSelect/Checkbox/NumberInput
    │   ├── dossier/                 # DossierHero, DossierSummaryAndTags, DossierDetailsAndMeters, DossierOffersAndDlc
    │   └── library/                 # LibraryCatalogList, LibraryExcludedList
    ├── hooks/                       # useDiscoverCatalog, useFxRates, useSidebarAnimation
    ├── db/                          # Neon serverless Drizzle client & PostgreSQL schema
    └── lib/
        ├── ai/                      # Query planner, deterministic fallback shelves & LLM shelf selector
        ├── catalog/                 # Postgres loader, SQL search/filter fast-path & deterministic filters
        ├── eshop/                   # Multi-region DLC scraper & matcher
        ├── ranking/                 # Text similarity, quality metrics, MMR ranker & fact packets
        ├── storage/                 # External localStorage stores (library, prefs, discover cache, moods)
        ├── cache.ts                 # Shared in-memory LRU and Postgres TTL cache
        ├── rateLimit.ts             # Sliding-window IP rate limiter
        ├── currency.ts              # 49 dedicated-eShop countries & price formatting
        ├── searchMatch.ts           # Title, acronym (BOTW, TOTK), ID & semantic keyword matcher
        └── tags.ts                  # English tag sanitization & normalization
```

---

## API Endpoints

| Endpoint | Method | Purpose |
| :--- | :--- | :--- |
| `/api/discover` | `POST` | Validates filters + user library (`zod`), runs deterministic filtering and MMR ranking, and returns paginated matches alongside curated shelves. |
| `/api/games` | `GET` | Direct catalog query supporting `q`, `hideSlop`, `limit`, `offset`, and `sort` (`quality` \| `az`). |
| `/api/dlc` | `GET` | Resolves Nintendo Switch DLCs/expansions via EU/JP storefronts with 7-day DB caching. |
| `/api/fx` | `GET` | Fetches USD conversion rates for all 49 supported eShop currencies (`open.er-api.com` + 6h memory/DB cache + fallback). |
| `/api/translate` | `POST` | Translates Japanese store text into English summaries (`1–2000` chars). |

---

## Getting Started

### 1. Prerequisites

- **Node.js 22+** and **npm**
- A **Neon Postgres** database (`DATABASE_URL`)

### 2. Installation & Environment

```bash
npm install
cp .env.example .env
```

Configure `.env` with your credentials:

| Variable | Required | Description |
| :--- | :---: | :--- |
| `DATABASE_URL` | Yes | Neon Postgres connection string |
| `IGDB_CLIENT_ID` / `IGDB_CLIENT_SECRET` | Optional | Twitch/IGDB developer credentials for critic/user metadata & artwork |
| `DEEPSEEK_API_KEY` | Optional | Enables AI query planning and editorial hooks (translation uses public APIs with DB/LRU cache) |
| `SELECTOR_LLM_BASE_URL` / `SELECTOR_LLM_MODEL` / `SELECTOR_LLM_API_KEY` | Optional | Any OpenAI-compatible selector endpoint (DeepSeek, Groq, Ollama, etc.) |
| `SELECTOR_LLM_DISABLED` | Optional | Set `true` to run 100% locally using deterministic math (`0` LLM tokens) |
| `RAWG_API_KEY` | Optional | Secondary metadata enrichment key |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Optional | Shared Redis rate limiter for multi-instance serverless deployments |
| `TRANSLATE_DAILY_CAP` | Optional | Global daily cap on `/api/translate` calls (defaults to `2000`) |

> **Supported Deployment Targets & Proxy Trust**: SwitchNext prefers platform-managed single-IP headers (`cf-connecting-ip`, `x-vercel-forwarded-for`, `x-real-ip`) and falls back to `x-forwarded-for`. Deploy behind **Vercel**, **Cloudflare**, or a reverse proxy configured to overwrite `x-forwarded-for` so clients cannot spoof rate-limit buckets; configure `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN` on multi-instance serverless hosts.

### 3. Database Setup & Initial Catalog Sync

```bash
# Push Drizzle schema to Neon Postgres
npm run db:push

# Quick starter sync (US, EU, JP) without LLM enrichment
npm run sync -- --limit=300 --skip-deepseek

# Full storefront sync (US, EU, JP), metadata, scores & offers
npm run sync
```

> **Automated Daily Sync**: [`.github/workflows/sync-catalog.yml`](.github/workflows/sync-catalog.yml) runs daily at `04:15 UTC` via GitHub Actions and also supports manual triggers (`workflow_dispatch`) with configurable `limit` and `skip_deepseek` options.

### 4. Local Development & Verification

```bash
# Start development server at http://localhost:3000
npm run dev

# Run ESLint, TypeScript check, and Vitest suite
npm run lint
npm run typecheck
npm test

# Build & serve production bundle
npm run build
npm run start
```

---

## How Scores Work

- **Overall Quality (`0–100`) — Why Bayesian Instead of a Simple Average**: A plain average treats a game with **1 review at 98/100** as better than a proven favorite with **60 critic reviews averaging 94/100 and 200 player reviews averaging 92/100**. To prevent tiny sample sizes from rigging the rankings, SwitchNext starts every rated game from a neutral baseline ("prior") of **73/100** worth **25 virtual reviews** (`C=73`, `M=25`), then blends in real critic reviews (weighted `2x`) and player reviews (`1x`).
  - A game with 1 critic score of `98` gets pulled toward the baseline (~`74.9`) because there isn't enough evidence yet.
  - A game with 60 critic reviews and 200 player reviews outweighs the 25-review baseline and keeps its ~`91.3` earned score.
  - Games significantly improved by post-launch patches receive a bounded uplift (`postLaunchRedemption` / strong player-vs-critic delta).
- **Unrated (`—`)**: When a game has `0` critic reviews and `0` player reviews, ranking math uses an internal prior (`45`) purely for tie-breaking, while cards and the Dossier badge render a neutral `—` ("Not enough reviews yet") and replace the rating bar with plain text. Setting **Min Quality Score** hides unrated titles.
- **Track Record & Hidden Gem (`0–100`)**: Track Record blends a publisher's share of validated games with a conservative baseline (`alpha0=1.5`, `beta0=3.5`)—so a 1-game indie isn't penalized for a small catalog, while a publisher flooding the store with dozens of unreviewed games gets flagged—alongside review footprint and Wikipedia readership (displaying `"Limited data: score is mostly neutral by default"` when those signals are absent). Hidden Gem compares Bayesian review quality against mainstream buzz (`wikiPageviews30d` + review counts), and shows `"Not enough review data to judge"` for unrated games.
- **Taste Match & Personalized Shelves**: Computes TF-IDF cosine similarity and IGDB similarity links from your **Loved**/**Owned**/**Skipped** library and active mood filters. Personalized shelves only include titles meeting the `tasteMatch >= 15` threshold and fall back to non-personalized titles when too few matches exist.
- **Cross-Region Matching (US, EU, JP)**: Sync links regional listings in priority order by Switch `applicationId` prefix, 4-character core product code (`HAC`/`BEE`/JP `icode`), normalized title and `alternativeNames`, Wikidata EN/JA title mapping, bilingual Latin prefixes, and conservative publisher + release-year matching with title/cover corroboration. JP listings whose descriptions state Japanese is unsupported (`本作は日本語に対応しておりません`) are labeled `"JP eShop listing"` rather than `"JP eShop exclusive"` and excluded from **Imports & Niche**.
