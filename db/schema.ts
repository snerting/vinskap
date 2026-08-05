import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  primaryKey,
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
    consumedBy: text("consumed_by").references(() => users.id),
    consumedAt: text("consumed_at"),
    consumptionId: text("consumption_id"),
  },
  (table) => [
    index("idx_bottles_cellar_status_vintage").on(table.cellarId, table.status, table.vintageId),
    check("bottles_status_check", sql`${table.status} IN ('available', 'consumed')`),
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

export const productLookupCache = sqliteTable("product_lookup_cache", {
  barcode: text("barcode").primaryKey(),
  provider: text("provider").notNull(),
  status: text("status").notNull(),
  payloadJson: text("payload_json").notNull(),
  fetchedAt: text("fetched_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  expiresAt: text("expires_at").notNull(),
});
