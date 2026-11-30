import { SQL, sql } from "drizzle-orm";
import {
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  serial,
  smallint,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const tsvector = customType<{ data: string }>({
  dataType() {
    return "tsvector";
  },
});

export const publishers = pgTable(
  "publishers",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    normalizedName: text("normalized_name").notNull(),
    totalTitles: integer("total_titles").notNull().default(0),
    validatedTitles: integer("validated_titles").notNull().default(0),
    spamTitles: integer("spam_titles").notNull().default(0),
    legitimacyEb: real("legitimacy_eb").notNull().default(0.3),
    isSlopMill: boolean("is_slop_mill").notNull().default(false),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("idx_publishers_norm_name").on(t.normalizedName)]
);

export const games = pgTable(
  "games",
  {
    id: serial("id").primaryKey(),
    canonicalGameId: text("canonical_game_id").notNull(),
    editionType: text("edition_type").notNull().default("base"), // base | deluxe_bundle | switch2_edition | dlc
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    normalizedTitle: text("normalized_title").notNull(),
    alternativeNames: text("alternative_names").array().notNull().default([]),
    applicationId: text("application_id"),
    productCodeCore: text("product_code_core"),

    igdbId: integer("igdb_id"),
    wikidataQid: text("wikidata_qid"),
    wikipediaTitle: text("wikipedia_title"),
    wikipediaUrl: text("wikipedia_url"),
    igdbUrl: text("igdb_url"),
    coverUrl: text("cover_url"),
    summary: text("summary"),

    // Hardware & Availability
    targetConsole: text("target_console").notNull().default("switch1"), // switch1 | switch2 | both
    hasSwitch2Upgrade: boolean("has_switch2_upgrade").notNull().default(false),
    ns2CompatibilityCode: smallint("ns2_compatibility_code"),
    firstReleaseYear: smallint("first_release_year"),
    switchReleaseYear: smallint("switch_release_year"),
    regionsAvailable: text("regions_available").array().notNull().default([]), // US | EU | JP
    isDelisted: boolean("is_delisted").notNull().default(false),
    hasPhysical: boolean("has_physical").notNull().default(false),
    physicalOnly: boolean("physical_only").notNull().default(false),
    supportedLanguages: text("supported_languages").array().notNull().default([]),
    supportsEnglish: boolean("supports_english").notNull().default(true),
    hasDemo: boolean("has_demo").notNull().default(false),
    isCloudVersion: boolean("is_cloud_version").notNull().default(false),
    includedInNso: boolean("included_in_nso").notNull().default(false),

    // Normalized Pricing (USD equivalent)
    lowestPriceUsdEquiv: real("lowest_price_usd_equiv"),
    lowestSaleUsdEquiv: real("lowest_sale_usd_equiv"),
    bestDiscountPct: smallint("best_discount_pct").notNull().default(0),

    // Fact Metrics
    criticScore: real("critic_score"),
    criticCount: integer("critic_count").notNull().default(0),
    userScore: real("user_score"),
    userCount: integer("user_count").notNull().default(0),
    bayesianScore: real("bayesian_score").notNull().default(45),
    effectiveQualityScore: real("effective_quality_score").notNull().default(45),
    hltbMainH: real("hltb_main_h"),
    hltbCompH: real("hltb_comp_h"),
    wikiPageviews30d: integer("wiki_pageviews_30d").notNull().default(0),
    eshopPopularityRank: integer("eshop_popularity_rank"),
    reportedSalesMillions: real("reported_sales_millions"),
    hiddenGemScore: real("hidden_gem_score").notNull().default(0),

    // Anti-Slop, Clone & Origin Fields
    publisherId: integer("publisher_id").references(() => publishers.id),
    publisherName: text("publisher_name"),
    productionTier: text("production_tier").notNull().default("indie_craft"), // aaa | aa | indie_craft | retro_reissue | suspected_slop
    releaseOrigin: text("release_origin").notNull().default("modern_original"), // modern_original | modern_port_or_remaster | retro_reissue
    craftLegitimacyScore: real("craft_legitimacy_score").notNull().default(50),
    isDiscountSpam: boolean("is_discount_spam").notNull().default(false),
    cloneRiskScore: real("clone_risk_score").notNull().default(0),
    cloneTargetTitle: text("clone_target_title"),
    slopRisk: text("slop_risk").notNull().default("none"), // none | suspicious | high
    postLaunchRedemption: boolean("post_launch_redemption").notNull().default(false),
    postLaunchNote: text("post_launch_note"),

    // Discovery & Tags
    genres: text("genres").array().notNull().default([]),
    themes: text("themes").array().notNull().default([]),
    keywords: text("keywords").array().notNull().default([]),
    gameModes: text("game_modes").array().notNull().default([]),
    perspectives: text("perspectives").array().notNull().default([]),
    mechanicsTags: text("mechanics_tags").array().notNull().default([]),
    similarIgdbIds: integer("similar_igdb_ids").array().notNull().default([]),
    franchiseId: integer("franchise_id"),
    franchiseName: text("franchise_name"),
    difficultyTier: smallint("difficulty_tier"),
    handHoldingLevel: smallint("hand_holding_level"),
    switchPerfTier: text("switch_perf_tier").notNull().default("unknown"), // solid_60 | stable_30 | compromised | cloud | unknown
    oneLineHook: text("one_line_hook"),
    isStale: boolean("is_stale").notNull().default(false),
    enrichedAt: timestamp("enriched_at"),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),

    searchTsv: tsvector("search_tsv")
      .notNull()
      .generatedAlwaysAs(
        (): SQL =>
          sql`to_tsvector('english', coalesce(${games.title}, '') || ' ' || coalesce(${games.publisherName}, '') || ' ' || coalesce(${games.oneLineHook}, ''))`
      ),
  },
  (t) => [
    uniqueIndex("idx_games_slug").on(t.slug),
    index("idx_games_canonical").on(t.canonicalGameId),
    index("idx_games_craft_quality").on(
      t.craftLegitimacyScore,
      t.effectiveQualityScore
    ),
    index("idx_games_search_tsv").using("gin", t.searchTsv),
  ]
);

export const gameEshopOffers = pgTable(
  "game_eshop_offers",
  {
    id: serial("id").primaryKey(),
    gameId: integer("game_id")
      .notNull()
      .references(() => games.id, { onDelete: "cascade" }),
    region: text("region").notNull(), // US | EU | JP
    nsuid: text("nsuid"),
    productCode: text("product_code"),
    salesStatus: text("sales_status").notNull().default("onsale"), // onsale | not_for_sale | unavailable | delisted
    currency: text("currency").notNull().default("USD"),
    regularPrice: real("regular_price"),
    salePrice: real("sale_price"),
    priceUsdEquiv: real("price_usd_equiv"),
    discountPct: smallint("discount_pct").notNull().default(0),
    obsDays90d: integer("obs_days_90d").notNull().default(1),
    deepSaleDays90d: integer("deep_sale_days_90d").notNull().default(0),
    hasDemo: boolean("has_demo").notNull().default(false),
    eshopUrl: text("eshop_url"),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("idx_eshop_game_region").on(t.gameId, t.region),
    index("idx_eshop_nsuid").on(t.nsuid),
  ]
);

export const discoverCache = pgTable("discover_cache", {
  cacheKey: text("cache_key").primaryKey(),
  payload: jsonb("payload").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const syncRuns = pgTable("sync_runs", {
  id: serial("id").primaryKey(),
  source: text("source").notNull(),
  cursorUpdatedAt: integer("cursor_updated_at"),
  fxRatesJson: jsonb("fx_rates_json"),
  regionCountsJson: jsonb("region_counts_json"),
  itemsProcessed: integer("items_processed").notNull().default(0),
  warnings: text("warnings").array().notNull().default([]),
  startedAt: timestamp("started_at").defaultNow().notNull(),
  finishedAt: timestamp("finished_at"),
});
