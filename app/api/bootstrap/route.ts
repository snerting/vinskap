import { seedDemoCellar } from "@/db/runtime";
import { ACCOUNTING_ACTIVITY_SQL, normalizeAccountingActivityQueryRows } from "@/lib/accounting-activity-query";
import {
  PRODUCT_AI_MANUAL_FIELD_NAMES,
  VINTAGE_AI_MANUAL_FIELD_NAMES,
  parseAiManualFields,
} from "@/lib/ai-manual-overrides";
import { buildAccountingActivities } from "@/lib/wine-accounting";
import { safeJsonList } from "@/lib/wine-logic";
import { normalizeFoodPairings, normalizeServingStyle } from "@/lib/wine-profile";
import {
  CONFIRMED_WINE_SOURCES_SQL,
  groupConfirmedWineSources,
  wineSourcesForVintage,
  type ConfirmedWineSourceRow,
} from "@/lib/wine-sources";
import { ensureAppUser, getAppUser, jsonError } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

function list<T>(result: D1Result<T>): T[] {
  return result.results ?? [];
}

type AvailableBottleRow = {
  bottleId: string;
  vintageId: string;
  purchaseDate: string;
  priceNokOre: number;
  addedAt: string;
  addedBy: string;
  tagIds: string | null;
};

type AvailableBottle = Omit<AvailableBottleRow, "vintageId" | "tagIds"> & { tagIds: string[] };

function groupAvailableBottles(result: D1Result<AvailableBottleRow>): Map<string, AvailableBottle[]> {
  const grouped = new Map<string, AvailableBottle[]>();
  for (const bottle of list(result)) {
    const current = grouped.get(bottle.vintageId) ?? [];
    current.push({
      bottleId: bottle.bottleId,
      purchaseDate: bottle.purchaseDate,
      priceNokOre: Number(bottle.priceNokOre ?? 0),
      addedAt: bottle.addedAt,
      addedBy: bottle.addedBy,
      tagIds: typeof bottle.tagIds === "string" && bottle.tagIds ? bottle.tagIds.split(",") : [],
    });
    grouped.set(bottle.vintageId, current);
  }
  return grouped;
}

export async function GET(request: Request) {
  try {
    const user = await getAppUser();
    if (!user) return Response.json({ error: "Du må logge inn." }, { status: 401 });
    const database = await ensureAppUser(user);
    if (user.isDemo && process.env.SEED_DEMO_DATA === "true") {
      await seedDemoCellar(database, user.userId);
    }

    const requestedCellar = new URL(request.url).searchParams.get("cellar");
    const cellarsResult = await database
      .prepare(`SELECT c.id, c.name, c.created_by AS createdBy,
          owner_user.display_name AS ownerDisplayName,
          m.role AS membershipRole, m.joined_at AS joinedAt
        FROM memberships m
        JOIN cellars c ON c.id = m.cellar_id
        JOIN users owner_user ON owner_user.id = c.created_by
        WHERE m.user_id = ? ORDER BY m.joined_at ASC`)
      .bind(user.userId)
      .all<{ id: string; name: string; createdBy: string; ownerDisplayName: string; membershipRole: string; joinedAt: string }>();
    const cellars = list(cellarsResult).map((item) => ({
      ...item,
      role: item.createdBy === user.userId ? "owner" : item.membershipRole,
    }));
    const cellar = cellars.find((item) => item.id === requestedCellar) ?? cellars[0] ?? null;

    if (!cellar) {
      return Response.json({
        user: { id: user.userId, email: user.email, displayName: user.displayName, isDemo: user.isDemo },
        cellar: null,
        cellars: [],
        members: [],
        wines: [],
        consumed: [],
        tags: [],
        stats: { available: 0, consumed: 0 },
        accounting: {
          inventoryValueNokOre: 0,
          consumedValueNokOre: 0,
          inventoryUnpricedCount: 0,
          consumedUnpricedCount: 0,
          monthly: [],
          activities: [],
          unpricedBottles: [],
        },
      });
    }

    const [
      membersResult,
      winesResult,
      consumedResult,
      tagsResult,
      statsResult,
      availableBottlesResult,
      accountingResult,
      accountingActivityResult,
      unpricedBottlesResult,
      wineSourcesResult,
    ] = await database.batch([
      database.prepare(`SELECT u.id, u.email, u.display_name AS displayName, m.role, m.joined_at AS joinedAt
        FROM memberships m JOIN users u ON u.id = m.user_id
        WHERE m.cellar_id = ? ORDER BY m.joined_at ASC`).bind(cellar.id),
      database.prepare(`SELECT
          v.id AS vintageId, p.id AS productId, p.barcode, p.name, p.producer,
          p.wine_type AS wineType, p.country, p.region, p.grapes_json AS grapesJson,
          p.image_url AS imageUrl, p.data_source AS dataSource, p.source_url AS sourceUrl,
          p.ai_manual_fields_json AS productAiManualFieldsJson,
          v.vintage_label AS vintage, v.drink_start AS drinkStart, v.drink_end AS drinkEnd,
          v.drink_source AS drinkSource, v.drink_confidence AS drinkConfidence,
          v.drink_explanation AS drinkExplanation, v.drink_window_manual AS drinkWindowManual,
          v.food_pairings_json AS foodPairingsJson, v.serving_style AS servingStyle,
          v.serving_advice AS servingAdvice, v.aromas_json AS aromasJson,
          v.flavors_json AS flavorsJson, v.tasting_note AS tastingNote,
          v.storage_advice AS storageAdvice,
          v.storage_temperature_min_c AS storageTemperatureMinC,
          v.storage_temperature_max_c AS storageTemperatureMaxC,
          v.serving_temperature_min_c AS servingTemperatureMinC,
          v.serving_temperature_max_c AS servingTemperatureMaxC,
          v.profile_source AS profileSource,
          v.ai_manual_fields_json AS vintageAiManualFieldsJson,
          SUM(CASE WHEN b.status = 'available' THEN 1 ELSE 0 END) AS availableCount,
          SUM(CASE WHEN b.status = 'consumed' THEN 1 ELSE 0 END) AS consumedCount,
          COUNT(b.id) AS totalCount, MAX(b.added_at) AS latestAdded,
          (SELECT GROUP_CONCAT(tag_id) FROM (
            SELECT DISTINCT bt.tag_id AS tag_id
            FROM bottles tagged_bottle
            JOIN bottle_tags bt ON bt.bottle_id = tagged_bottle.id
            WHERE tagged_bottle.vintage_id = v.id AND tagged_bottle.cellar_id = b.cellar_id
              AND tagged_bottle.status = 'available'
            ORDER BY bt.tag_id ASC
          )) AS tagIds
        FROM bottles b
        JOIN wine_vintages v ON v.id = b.vintage_id
        JOIN wine_products p ON p.id = v.product_id
        WHERE b.cellar_id = ?
        GROUP BY v.id, p.id
        ORDER BY latestAdded DESC`).bind(cellar.id),
      database.prepare(`SELECT
          c.id, c.bottle_id AS bottleId, c.consumed_at AS consumedAt, c.rating, c.note,
          c.food_tags_json AS foodTagsJson, c.occasion_tags_json AS occasionTagsJson,
          u.display_name AS consumedBy, v.id AS vintageId, v.vintage_label AS vintage,
          p.id AS productId, p.name, p.producer, p.wine_type AS wineType, p.image_url AS imageUrl
        FROM consumptions c
        JOIN bottles b ON b.id = c.bottle_id
        JOIN wine_vintages v ON v.id = b.vintage_id
        JOIN wine_products p ON p.id = v.product_id
        JOIN users u ON u.id = c.user_id
        WHERE c.cellar_id = ?
        ORDER BY c.consumed_at DESC LIMIT 100`).bind(cellar.id),
      database.prepare(`SELECT t.id, t.name, t.color, COUNT(DISTINCT b.vintage_id) AS wineCount
        FROM tags t
        LEFT JOIN bottle_tags bt ON bt.tag_id = t.id
        LEFT JOIN bottles b ON b.id = bt.bottle_id AND b.cellar_id = t.cellar_id
        WHERE t.cellar_id = ? GROUP BY t.id ORDER BY t.name COLLATE NOCASE`).bind(cellar.id),
      database.prepare(`SELECT
          SUM(CASE WHEN status = 'available' THEN 1 ELSE 0 END) AS available,
          SUM(CASE WHEN status = 'consumed' THEN 1 ELSE 0 END) AS consumed,
          SUM(CASE WHEN status = 'available' THEN price_nok_ore ELSE 0 END) AS inventoryValueNokOre,
          SUM(CASE WHEN status = 'consumed' THEN price_nok_ore ELSE 0 END) AS consumedValueNokOre,
          SUM(CASE WHEN status = 'available' AND price_nok_ore = 0 THEN 1 ELSE 0 END) AS inventoryUnpricedCount,
          SUM(CASE WHEN status = 'consumed' AND price_nok_ore = 0 THEN 1 ELSE 0 END) AS consumedUnpricedCount
        FROM bottles WHERE cellar_id = ?`).bind(cellar.id),
      database.prepare(`SELECT
          b.id AS bottleId, b.vintage_id AS vintageId, b.purchase_date AS purchaseDate,
          b.price_nok_ore AS priceNokOre, b.added_at AS addedAt,
          u.display_name AS addedBy,
          (SELECT GROUP_CONCAT(tag_id) FROM (
            SELECT bt.tag_id AS tag_id FROM bottle_tags bt
            WHERE bt.bottle_id = b.id ORDER BY bt.tag_id ASC
          )) AS tagIds
        FROM bottles b
        JOIN wine_vintages v ON v.id = b.vintage_id
        JOIN wine_products p ON p.id = v.product_id
        JOIN users u ON u.id = b.added_by
        WHERE b.cellar_id = ? AND p.cellar_id = ? AND b.status = 'available'
        ORDER BY b.vintage_id ASC, b.purchase_date DESC, b.added_at DESC, b.id DESC`)
        .bind(cellar.id, cellar.id),
      database.prepare(`SELECT kind, month, SUM(valueNokOre) AS valueNokOre FROM (
          SELECT 'added' AS kind, substr(purchase_date, 1, 7) AS month, price_nok_ore AS valueNokOre
          FROM bottles WHERE cellar_id = ?
          UNION ALL
          SELECT 'consumed' AS kind, substr(c.consumed_at, 1, 7) AS month, b.price_nok_ore AS valueNokOre
          FROM consumptions c JOIN bottles b ON b.id = c.bottle_id
          WHERE c.cellar_id = ?
          UNION ALL
          SELECT 'removed' AS kind, substr(removed_at, 1, 7) AS month, price_nok_ore AS valueNokOre
          FROM bottles WHERE cellar_id = ? AND status = 'removed' AND removed_at IS NOT NULL
        ) WHERE month IS NOT NULL AND month <> '' GROUP BY kind, month ORDER BY month ASC, kind ASC`)
        .bind(cellar.id, cellar.id, cellar.id),
      database.prepare(ACCOUNTING_ACTIVITY_SQL)
        .bind(cellar.id, cellar.id, cellar.id, cellar.id, cellar.id),
      database.prepare(`SELECT
          b.id AS bottleId, b.status, b.purchase_date AS purchaseDate,
          COALESCE(c.consumed_at, b.consumed_at) AS consumedAt,
          v.id AS vintageId, v.vintage_label AS vintage,
          p.name, p.producer, p.wine_type AS wineType, p.image_url AS imageUrl
        FROM bottles b
        JOIN wine_vintages v ON v.id = b.vintage_id
        JOIN wine_products p ON p.id = v.product_id
        LEFT JOIN consumptions c ON c.bottle_id = b.id
        WHERE b.cellar_id = ? AND p.cellar_id = ? AND b.price_nok_ore = 0
          AND b.status IN ('available', 'consumed')
        ORDER BY CASE b.status WHEN 'available' THEN 0 ELSE 1 END,
          COALESCE(c.consumed_at, b.purchase_date) DESC, p.name COLLATE NOCASE ASC`)
        .bind(cellar.id, cellar.id),
      database.prepare(CONFIRMED_WINE_SOURCES_SQL).bind(cellar.id, cellar.id),
    ]);

    const availableBottlesByVintage = groupAvailableBottles(
      availableBottlesResult as D1Result<AvailableBottleRow>,
    );
    const wineSourcesByVintage = groupConfirmedWineSources(
      list(wineSourcesResult as D1Result<ConfirmedWineSourceRow>),
    );
    const wines = list(winesResult as D1Result<Record<string, unknown>>).map((wine) => ({
      ...wine,
      availableCount: Number(wine.availableCount ?? 0),
      consumedCount: Number(wine.consumedCount ?? 0),
      totalCount: Number(wine.totalCount ?? 0),
      drinkWindowManual: Boolean(wine.drinkWindowManual),
      storageTemperatureMinC: wine.storageTemperatureMinC == null ? null : Number(wine.storageTemperatureMinC),
      storageTemperatureMaxC: wine.storageTemperatureMaxC == null ? null : Number(wine.storageTemperatureMaxC),
      servingTemperatureMinC: wine.servingTemperatureMinC == null ? null : Number(wine.servingTemperatureMinC),
      servingTemperatureMaxC: wine.servingTemperatureMaxC == null ? null : Number(wine.servingTemperatureMaxC),
      grapes: safeJsonList(wine.grapesJson),
      foodPairings: normalizeFoodPairings(safeJsonList(wine.foodPairingsJson)),
      servingStyle: normalizeServingStyle(wine.servingStyle),
      aromas: safeJsonList(wine.aromasJson),
      flavors: safeJsonList(wine.flavorsJson),
      productAiManualFields: parseAiManualFields(
        typeof wine.productAiManualFieldsJson === "string" ? wine.productAiManualFieldsJson : null,
        PRODUCT_AI_MANUAL_FIELD_NAMES,
      ),
      vintageAiManualFields: parseAiManualFields(
        typeof wine.vintageAiManualFieldsJson === "string" ? wine.vintageAiManualFieldsJson : null,
        VINTAGE_AI_MANUAL_FIELD_NAMES,
      ),
      sources: wineSourcesForVintage(
        wineSourcesByVintage,
        String(wine.vintageId),
        wine.dataSource === "openai_label" ? null : wine.sourceUrl,
      ),
      tagIds: typeof wine.tagIds === "string" && wine.tagIds ? wine.tagIds.split(",") : [],
      availableBottles: availableBottlesByVintage.get(String(wine.vintageId)) ?? [],
      grapesJson: undefined,
      foodPairingsJson: undefined,
      aromasJson: undefined,
      flavorsJson: undefined,
      productAiManualFieldsJson: undefined,
      vintageAiManualFieldsJson: undefined,
    }));
    const consumed = list(consumedResult as D1Result<Record<string, unknown>>).map((item) => ({
      ...item,
      rating: item.rating == null ? null : Number(item.rating),
      foodTags: safeJsonList(item.foodTagsJson),
      occasionTags: safeJsonList(item.occasionTagsJson),
      foodTagsJson: undefined,
      occasionTagsJson: undefined,
    }));
    const statsRow = list(statsResult as D1Result<Record<string, unknown>>)[0] ?? {};
    const accountingByMonth = new Map<string, { month: string; addedValueNokOre: number; consumedValueNokOre: number; removedValueNokOre: number }>();
    for (const row of list(accountingResult as D1Result<Record<string, unknown>>)) {
      const month = String(row.month ?? "");
      if (!/^\d{4}-\d{2}$/.test(month)) continue;
      const item = accountingByMonth.get(month) ?? { month, addedValueNokOre: 0, consumedValueNokOre: 0, removedValueNokOre: 0 };
      const value = Number(row.valueNokOre ?? 0);
      if (row.kind === "added") item.addedValueNokOre = value;
      if (row.kind === "consumed") item.consumedValueNokOre = value;
      if (row.kind === "removed") item.removedValueNokOre = value;
      accountingByMonth.set(month, item);
    }
    const accountingActivities = buildAccountingActivities(
      normalizeAccountingActivityQueryRows(list(accountingActivityResult as D1Result<Record<string, unknown>>)),
    );

    return Response.json({
      user: { id: user.userId, email: user.email, displayName: user.displayName, isDemo: user.isDemo },
      cellar,
      cellars,
      members: list(membersResult as D1Result<Record<string, unknown>>),
      wines,
      consumed,
      tags: list(tagsResult as D1Result<Record<string, unknown>>).map((tag) => ({ ...tag, wineCount: Number(tag.wineCount ?? 0) })),
      stats: { available: Number(statsRow.available ?? 0), consumed: Number(statsRow.consumed ?? 0) },
      accounting: {
        inventoryValueNokOre: Number(statsRow.inventoryValueNokOre ?? 0),
        consumedValueNokOre: Number(statsRow.consumedValueNokOre ?? 0),
        inventoryUnpricedCount: Number(statsRow.inventoryUnpricedCount ?? 0),
        consumedUnpricedCount: Number(statsRow.consumedUnpricedCount ?? 0),
        monthly: [...accountingByMonth.values()],
        activities: accountingActivities,
        unpricedBottles: list(unpricedBottlesResult as D1Result<Record<string, unknown>>),
      },
      syncedAt: new Date().toISOString(),
    });
  } catch (error) {
    return jsonError(error);
  }
}
