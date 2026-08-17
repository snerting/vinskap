import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

const timestamps = {
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
};

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  displayName: text("display_name").notNull(),
  ...timestamps,
});

export const storageCleanupQueue = sqliteTable("storage_cleanup_queue", {
  r2Key: text("r2_key").primaryKey(),
  queuedAt: text("queued_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const cellars = sqliteTable("cellars", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  createdBy: text("created_by").notNull().references(() => users.id),
  ...timestamps,
});

export const memberships = sqliteTable(
  "memberships",
  {
    cellarId: text("cellar_id").notNull().references(() => cellars.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    role: text("role").notNull().default("member"),
    joinedAt: text("joined_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    primaryKey({ columns: [table.cellarId, table.userId] }),
    index("idx_memberships_user_id").on(table.userId),
  ],
);

export const invitations = sqliteTable(
  "invitations",
  {
    id: text("id").primaryKey(),
    cellarId: text("cellar_id").notNull().references(() => cellars.id, { onDelete: "cascade" }),
    email: text("email"),
    role: text("role").notNull().default("member"),
    tokenHash: text("token_hash").notNull().unique(),
    status: text("status").notNull().default("pending"),
    expiresAt: text("expires_at").notNull(),
    createdBy: text("created_by").notNull().references(() => users.id),
    acceptedBy: text("accepted_by").references(() => users.id),
    acceptedAt: text("accepted_at"),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [index("idx_invitations_cellar_status").on(table.cellarId, table.status)],
);

export const wineProducts = sqliteTable(
  "wine_products",
  {
    id: text("id").primaryKey(),
    cellarId: text("cellar_id").notNull().references(() => cellars.id, { onDelete: "cascade" }),
    barcode: text("barcode").notNull(),
    name: text("name").notNull(),
    producer: text("producer"),
    wineType: text("wine_type").notNull().default("red"),
    country: text("country"),
    region: text("region"),
    grapesJson: text("grapes_json").notNull().default("[]"),
    imageUrl: text("image_url"),
    dataSource: text("data_source").notNull().default("manual"),
    sourceUrl: text("source_url"),
    aiManualFieldsJson: text("ai_manual_fields_json").notNull().default("[]"),
    ...timestamps,
  },
  (table) => [uniqueIndex("idx_wine_products_cellar_barcode").on(table.cellarId, table.barcode)],
);

export const wineVintages = sqliteTable(
  "wine_vintages",
  {
    id: text("id").primaryKey(),
    productId: text("product_id").notNull().references(() => wineProducts.id, { onDelete: "cascade" }),
    vintageLabel: text("vintage_label").notNull(),
    drinkStart: text("drink_start"),
    drinkEnd: text("drink_end"),
    drinkSource: text("drink_source").notNull().default("estimate"),
    drinkConfidence: text("drink_confidence").notNull().default("low"),
    drinkExplanation: text("drink_explanation"),
    drinkWindowManual: integer("drink_window_manual", { mode: "boolean" }).notNull().default(false),
    foodPairingsJson: text("food_pairings_json").notNull().default("[]"),
    servingStyle: text("serving_style").notNull().default("unknown"),
    servingAdvice: text("serving_advice"),
    aromasJson: text("aromas_json").notNull().default("[]"),
    flavorsJson: text("flavors_json").notNull().default("[]"),
    tastingNote: text("tasting_note"),
    storageAdvice: text("storage_advice"),
    storageTemperatureMinC: real("storage_temperature_min_c"),
    storageTemperatureMaxC: real("storage_temperature_max_c"),
    servingTemperatureMinC: real("serving_temperature_min_c"),
    servingTemperatureMaxC: real("serving_temperature_max_c"),
    profileSource: text("profile_source").notNull().default("manual"),
    aiManualFieldsJson: text("ai_manual_fields_json").notNull().default("[]"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("idx_wine_vintages_product_vintage").on(table.productId, table.vintageLabel),
    index("idx_wine_vintages_drink_end").on(table.drinkEnd),
  ],
);

export const bottles = sqliteTable(
  "bottles",
  {
    id: text("id").primaryKey(),
    cellarId: text("cellar_id").notNull().references(() => cellars.id, { onDelete: "cascade" }),
    vintageId: text("vintage_id").notNull().references(() => wineVintages.id),
    status: text("status").notNull().default("available"),
    addedBy: text("added_by").notNull().references(() => users.id),
    addedAt: text("added_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    purchaseDate: text("purchase_date").notNull().default(sql`CURRENT_DATE`),
    priceNokOre: integer("price_nok_ore").notNull().default(0),
    consumedBy: text("consumed_by").references(() => users.id),
    consumedAt: text("consumed_at"),
    consumptionId: text("consumption_id"),
    removedBy: text("removed_by").references(() => users.id),
    removedAt: text("removed_at"),
    removalReason: text("removal_reason"),
  },
  (table) => [
    index("idx_bottles_cellar_status_vintage").on(table.cellarId, table.status, table.vintageId),
    check("bottles_status_check", sql`${table.status} IN ('available', 'consumed', 'removed')`),
    check(
      "bottles_removal_reason_check",
      sql`${table.removalReason} IS NULL OR ${table.removalReason} IN ('given_away', 'broken', 'other')`,
    ),
    check(
      "bottles_removal_state_check",
      sql`(
        ${table.status} = 'removed'
        AND ${table.removedBy} IS NOT NULL
        AND ${table.removedAt} IS NOT NULL
        AND ${table.removalReason} IS NOT NULL
      ) OR (
        ${table.status} <> 'removed'
        AND ${table.removedBy} IS NULL
        AND ${table.removedAt} IS NULL
        AND ${table.removalReason} IS NULL
      )`,
    ),
    check("bottles_purchase_date_check", sql`date(${table.purchaseDate}) = ${table.purchaseDate}`),
    check(
      "bottles_price_nok_ore_check",
      sql`typeof(${table.priceNokOre}) = 'integer' AND ${table.priceNokOre} BETWEEN 0 AND 9999999`,
    ),
  ],
);

export const consumptions = sqliteTable(
  "consumptions",
  {
    id: text("id").primaryKey(),
    cellarId: text("cellar_id").notNull().references(() => cellars.id, { onDelete: "cascade" }),
    bottleId: text("bottle_id").notNull().references(() => bottles.id),
    userId: text("user_id").notNull().references(() => users.id),
    consumedAt: text("consumed_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    rating: integer("rating"),
    note: text("note"),
    foodTagsJson: text("food_tags_json").notNull().default("[]"),
    occasionTagsJson: text("occasion_tags_json").notNull().default("[]"),
    updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    uniqueIndex("idx_consumptions_bottle").on(table.bottleId),
    index("idx_consumptions_cellar_date").on(table.cellarId, table.consumedAt),
    check("consumptions_rating_check", sql`${table.rating} IS NULL OR (${table.rating} BETWEEN 1 AND 5)`),
  ],
);

export const tags = sqliteTable(
  "tags",
  {
    id: text("id").primaryKey(),
    cellarId: text("cellar_id").notNull().references(() => cellars.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    color: text("color").notNull().default("burgundy"),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [uniqueIndex("idx_tags_cellar_name").on(table.cellarId, table.name)],
);

export const wineTags = sqliteTable(
  "wine_tags",
  {
    vintageId: text("vintage_id").notNull().references(() => wineVintages.id, { onDelete: "cascade" }),
    tagId: text("tag_id").notNull().references(() => tags.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.vintageId, table.tagId] })],
);

export const bottleTags = sqliteTable(
  "bottle_tags",
  {
    bottleId: text("bottle_id").notNull().references(() => bottles.id, { onDelete: "cascade" }),
    tagId: text("tag_id").notNull().references(() => tags.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.bottleId, table.tagId] }),
    index("idx_bottle_tags_tag_id").on(table.tagId),
  ],
);

export const productLookupCache = sqliteTable("product_lookup_cache", {
  barcode: text("barcode").primaryKey(),
  provider: text("provider").notNull(),
  status: text("status").notNull(),
  payloadJson: text("payload_json").notNull(),
  fetchedAt: text("fetched_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  lastEnrichmentAttemptAt: text("last_enrichment_attempt_at"),
  aiEnrichmentJson: text("ai_enrichment_json"),
  cacheVersion: integer("cache_version").notNull().default(1),
  expiresAt: text("expires_at").notNull(),
});

export const productLookupFeedback = sqliteTable(
  "product_lookup_feedback",
  {
    barcode: text("barcode").notNull().references(() => productLookupCache.barcode, { onDelete: "cascade" }),
    cacheVersion: integer("cache_version").notNull(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    verdict: text("verdict").notNull(),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    primaryKey({ columns: [table.barcode, table.cacheVersion, table.userId] }),
    index("idx_product_lookup_feedback_tally").on(table.barcode, table.cacheVersion, table.verdict),
    check("product_lookup_feedback_verdict_check", sql`${table.verdict} IN ('correct', 'incorrect')`),
  ],
);

export const identificationRuns = sqliteTable(
  "identification_runs",
  {
    id: text("id").primaryKey(),
    cellarId: text("cellar_id").notNull().references(() => cellars.id, { onDelete: "cascade" }),
    requestedBy: text("requested_by").notNull().references(() => users.id),
    barcode: text("barcode").notNull(),
    imageSetHash: text("image_set_hash").notNull(),
    status: text("status").notNull().default("pending"),
    model: text("model"),
    fallbackModel: text("fallback_model"),
    usedFallback: integer("used_fallback", { mode: "boolean" }).notNull().default(false),
    promptVersion: text("prompt_version").notNull(),
    schemaVersion: text("schema_version").notNull(),
    responseJson: text("response_json"),
    errorCode: text("error_code"),
    expiresAt: text("expires_at").notNull(),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    completedAt: text("completed_at"),
  },
  (table) => [
    uniqueIndex("idx_identification_runs_dedupe").on(
      table.cellarId,
      table.barcode,
      table.imageSetHash,
      table.promptVersion,
      table.schemaVersion,
    ),
    index("idx_identification_runs_cellar_barcode_status").on(table.cellarId, table.barcode, table.status),
    index("idx_identification_runs_status_expires").on(table.status, table.expiresAt),
    index("idx_identification_runs_cellar_created").on(table.cellarId, table.createdAt),
  ],
);

export const labelImages = sqliteTable(
  "label_images",
  {
    id: text("id").primaryKey(),
    cellarId: text("cellar_id").notNull().references(() => cellars.id, { onDelete: "cascade" }),
    uploadedBy: text("uploaded_by").notNull().references(() => users.id),
    analysisRunId: text("analysis_run_id").references(() => identificationRuns.id, { onDelete: "set null" }),
    barcode: text("barcode").notNull(),
    r2Key: text("r2_key").notNull().unique(),
    labelType: text("label_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    mimeType: text("mime_type").notNull(),
    sha256: text("sha256").notNull(),
    width: integer("width"),
    height: integer("height"),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    index("idx_label_images_cellar_barcode_created").on(table.cellarId, table.barcode, table.createdAt),
    index("idx_label_images_run").on(table.analysisRunId),
    index("idx_label_images_cellar_hash").on(table.cellarId, table.sha256),
  ],
);

export const identificationCandidates = sqliteTable(
  "identification_candidates",
  {
    id: text("id").primaryKey(),
    runId: text("run_id").notNull().references(() => identificationRuns.id, { onDelete: "cascade" }),
    candidateId: text("candidate_id").notNull(),
    ordinal: integer("ordinal").notNull(),
    producer: text("producer"),
    name: text("name"),
    vintageYear: integer("vintage_year"),
    confidence: text("confidence").notNull(),
    payloadJson: text("payload_json").notNull(),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    uniqueIndex("idx_identification_candidates_run_candidate").on(table.runId, table.candidateId),
    index("idx_identification_candidates_run_ordinal").on(table.runId, table.ordinal),
  ],
);

export const identificationSources = sqliteTable(
  "identification_sources",
  {
    id: text("id").primaryKey(),
    runId: text("run_id").notNull().references(() => identificationRuns.id, { onDelete: "cascade" }),
    sourceId: text("source_id").notNull(),
    url: text("url").notNull(),
    title: text("title").notNull(),
    publisher: text("publisher"),
    retrievedAt: text("retrieved_at").notNull(),
    sourceType: text("source_type").notNull(),
    supportsFieldsJson: text("supports_fields_json").notNull().default("[]"),
  },
  (table) => [
    uniqueIndex("idx_identification_sources_run_source").on(table.runId, table.sourceId),
    index("idx_identification_sources_run").on(table.runId),
  ],
);

export const identificationConfirmations = sqliteTable(
  "identification_confirmations",
  {
    id: text("id").primaryKey(),
    runId: text("run_id").notNull().references(() => identificationRuns.id, { onDelete: "cascade" }),
    candidateId: text("candidate_id").notNull(),
    cellarId: text("cellar_id").notNull().references(() => cellars.id, { onDelete: "cascade" }),
    confirmedBy: text("confirmed_by").notNull().references(() => users.id),
    productId: text("product_id").notNull().references(() => wineProducts.id),
    vintageId: text("vintage_id").notNull().references(() => wineVintages.id),
    confirmedPayloadJson: text("confirmed_payload_json").notNull(),
    wasEdited: integer("was_edited", { mode: "boolean" }).notNull().default(false),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    index("idx_identification_confirmations_cellar_created").on(table.cellarId, table.createdAt),
    index("idx_identification_confirmations_run").on(table.runId),
  ],
);
